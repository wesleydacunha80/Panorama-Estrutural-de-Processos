import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { MAX_OPEN_TASKS, MAX_TASK_NOTES_LENGTH, type PersonalTask } from "@/lib/panorama/personal-tasks";

/**
 * Integração das tarefas pessoais (/api/tarefas) com PostgreSQL real: cria um
 * banco temporário, aplica as migrations e chama os handlers de verdade. Só a
 * sessão (getPanoramaAccess) e o `server-only` são simulados.
 *
 * O `bun test` compartilha o cache de módulos entre arquivos: o singleton de
 * `@/lib/prisma` pode já apontar para o banco de outro teste. Por isso o módulo
 * é trocado por um PrismaClient real ligado ao banco temporário e, no fim, por
 * um client preguiçoso que usa o DATABASE_URL do momento (não vaza para os
 * próximos arquivos).
 *
 * Pré-requisito: TEST_DATABASE_URL (ou Postgres em localhost:5432 com usuário
 * que possa criar bancos). Sem ele o teste é pulado, com aviso.
 */

const baseDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";
const testDbName = `personal_tasks_${crypto.randomUUID().replaceAll("-", "")}`;
const testDatabaseUrl = (() => {
  const parsed = new URL(baseDatabaseUrl);
  parsed.pathname = `/${testDbName}`;
  return parsed.toString();
})();

async function withClient<T>(url: string, run: (client: Client) => Promise<T>) {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

// Cria e apaga bancos: só em Postgres local.
const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseDatabaseUrl).hostname);
const hasPostgres =
  isLocal &&
  (await withClient(baseDatabaseUrl, (c) => c.query("select 1"))
    .then(() => true)
    .catch(() => false));
if (!hasPostgres) {
  console.warn(
    `[personal-tasks.integration] pulado: Postgres local indisponível em ${new URL(baseDatabaseUrl).host}`,
  );
}

/** Usuário da sessão simulada (null = sem sessão / banido). */
let sessionUser: string | null = null;

type ListRoute = typeof import("@/app/api/tarefas/route");
type ItemRoute = typeof import("@/app/api/tarefas/[id]/route");
let list: ListRoute;
let item: ItemRoute;
let db: Client;
let testPrisma: PrismaClient | undefined;

/** Client criado no primeiro uso, com o DATABASE_URL vigente nesse momento. */
function lazyPrisma() {
  let client: PrismaClient | undefined;
  return new Proxy({} as PrismaClient, {
    get(_target, key) {
      client ??= new PrismaClient({ adapter: new PrismaPg(globalThis.process.env.DATABASE_URL!) });
      const value = Reflect.get(client, key);
      return typeof value === "function" ? value.bind(client) : value;
    },
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

function as(user: string | null) {
  sessionUser = user;
}

async function getTasks(query = "") {
  const response = await list.GET(new Request(`http://localhost/api/tarefas${query}`));
  return { response, tasks: response.ok ? ((await response.json()) as { tasks: PersonalTask[] }).tasks : [] };
}

function jsonRequest(method: string, body: unknown) {
  return new Request("http://localhost/api/tarefas", {
    method,
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function create(body: unknown) {
  const response = await list.POST(jsonRequest("POST", body));
  const payload = (await response.json()) as { task?: PersonalTask; error?: string };
  return { response, task: payload.task, error: payload.error };
}

async function patch(id: string, body: unknown) {
  const response = await item.PATCH(jsonRequest("PATCH", body), { params: Promise.resolve({ id }) });
  const payload = (await response.json()) as { task?: PersonalTask; error?: string };
  return { response, task: payload.task };
}

function remove(id: string) {
  return item.DELETE(new Request("http://localhost/api/tarefas", { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

async function storedTask(id: string) {
  const result = await db.query<{
    userId: string;
    title: string;
    notes: string;
    done: boolean;
    doneAt: Date | null;
  }>(
    `select "userId", title, notes, done, "doneAt" from personal_task where id = $1`,
    [id],
  );
  return result.rows[0];
}

/** Insere direto no banco (datas no passado, volume). */
async function insertTask(userId: string, fields: { title: string; dueDate: string; doneAt?: Date }) {
  const id = crypto.randomUUID();
  await db.query(
    `insert into personal_task (id, "userId", title, "dueDate", done, "doneAt", "updatedAt")
     values ($1, $2, $3, $4, $5, $6, now())`,
    [id, userId, fields.title, fields.dueDate, Boolean(fields.doneAt), fields.doneAt ?? null],
  );
  return id;
}

describe.skipIf(!hasPostgres)("tarefas pessoais (Postgres real)", () => {
  beforeAll(async () => {
    await withClient(baseDatabaseUrl, (c) => c.query(`create database "${testDbName}"`));
    db = new Client({ connectionString: testDatabaseUrl });
    await db.connect();
    const dir = join(globalThis.process.cwd(), "prisma", "migrations");
    for (const name of (await readdir(dir)).filter((n) => /^\d/.test(n)).sort()) {
      await db.query(await readFile(join(dir, name, "migration.sql"), "utf8"));
    }
    for (const id of ["u-a", "u-b", "u-c", "u-gone"]) {
      await db.query(`insert into "user" (id, name, email, "updatedAt") values ($1, $1, $2, now())`, [
        id,
        `${id}@teste.local`,
      ]);
    }

    // Defesa extra: se o mock do client falhar, o módulo real também cai no banco temporário.
    globalThis.process.env.DATABASE_URL = testDatabaseUrl;
    testPrisma = new PrismaClient({ adapter: new PrismaPg(testDatabaseUrl) });
    const prisma = testPrisma;
    mock.module("server-only", () => ({}));
    mock.module("@/lib/prisma", () => ({ prisma }));
    mock.module("@/lib/panorama/server/access", () => ({
      getPanoramaAccess: async () =>
        sessionUser ? { userId: sessionUser, userName: sessionUser } : null,
    }));
    list = await import("@/app/api/tarefas/route");
    item = await import("@/app/api/tarefas/[id]/route");
  }, 60_000);

  afterAll(async () => {
    if (!hasPostgres) return;
    const prisma = lazyPrisma();
    mock.module("@/lib/prisma", () => ({ prisma }));
    await testPrisma?.$disconnect();
    await db?.end();
    await withClient(baseDatabaseUrl, (c) =>
      c.query(`drop database if exists "${testDbName}" with (force)`),
    );
  });

  test("sem sessão: 401 em todas as rotas", async () => {
    as(null);
    const id = crypto.randomUUID();
    expect((await list.GET(new Request("http://localhost/api/tarefas"))).status).toBe(401);
    expect((await create({ title: "x", dueDate: "2026-12-10" })).response.status).toBe(401);
    expect((await patch(id, { done: true })).response.status).toBe(401);
    expect((await remove(id)).status).toBe(401);
  });

  test("criar devolve 201 com uuid, datas ISO e no-store", async () => {
    as("u-a");
    const { response, task } = await create({ title: "  Ligar para o fornecedor ", dueDate: "2026-12-10" });
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(task).toMatchObject({
      title: "Ligar para o fornecedor",
      notes: "",
      dueDate: "2026-12-10",
      done: false,
      doneAt: null,
    });
    expect(task!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Date(task!.createdAt).toISOString()).toBe(task!.createdAt);
    expect(task).not.toHaveProperty("userId");
    expect((await storedTask(task!.id)).userId).toBe("u-a");
  });

  test("observações: criar com e sem, editar, limpar e devolver no GET", async () => {
    as("u-a");
    const withNotes = await create({
      title: "Reunião de status",
      dueDate: "2026-12-15",
      notes: "  Levar a ata.\nConfirmar a pauta com o time.  ",
    });
    expect(withNotes.response.status).toBe(201);
    expect(withNotes.task!.notes).toBe("Levar a ata.\nConfirmar a pauta com o time.");
    expect((await storedTask(withNotes.task!.id)).notes).toBe("Levar a ata.\nConfirmar a pauta com o time.");

    const without = await create({ title: "Sem observação", dueDate: "2026-12-15" });
    expect(without.response.status).toBe(201);
    expect(without.task!.notes).toBe("");
    expect((await storedTask(without.task!.id)).notes).toBe("");

    const max = await create({ title: "No limite", dueDate: "2026-12-15", notes: "n".repeat(MAX_TASK_NOTES_LENGTH) });
    expect(max.response.status).toBe(201);
    expect(max.task!.notes).toHaveLength(MAX_TASK_NOTES_LENGTH);

    // Editar só as observações não mexe no resto.
    const edited = await patch(without.task!.id, { notes: "Adicionada depois" });
    expect(edited.response.status).toBe(200);
    expect(edited.task).toMatchObject({ title: "Sem observação", dueDate: "2026-12-15", notes: "Adicionada depois" });
    // Editar outro campo preserva as observações; "" limpa.
    expect((await patch(withNotes.task!.id, { done: true })).task!.notes).toBe(
      "Levar a ata.\nConfirmar a pauta com o time.",
    );
    expect((await patch(max.task!.id, { notes: "" })).task!.notes).toBe("");

    const { tasks } = await getTasks();
    const byId = new Map(tasks.map((t) => [t.id, t]));
    expect(byId.get(withNotes.task!.id)!.notes).toBe("Levar a ata.\nConfirmar a pauta com o time.");
    expect(byId.get(without.task!.id)!.notes).toBe("Adicionada depois");
    expect(byId.get(max.task!.id)!.notes).toBe("");
    expect(tasks.every((t) => typeof t.notes === "string")).toBe(true);
  });

  test("observações acima do limite ou com tipo errado: 400 e nada muda", async () => {
    as("u-a");
    const tooLong = "n".repeat(MAX_TASK_NOTES_LENGTH + 1);
    const before = (await getTasks()).tasks.length;
    const rejected = await create({ title: "longa", dueDate: "2026-12-16", notes: tooLong });
    expect(rejected.response.status).toBe(400);
    expect(rejected.error).toContain(String(MAX_TASK_NOTES_LENGTH));
    expect((await create({ title: "tipo", dueDate: "2026-12-16", notes: 42 })).response.status).toBe(400);
    expect((await getTasks()).tasks.length).toBe(before);

    const { task } = await create({ title: "manter", dueDate: "2026-12-16", notes: "original" });
    expect((await patch(task!.id, { notes: tooLong })).response.status).toBe(400);
    expect((await patch(task!.id, { notes: null })).response.status).toBe(400);
    expect((await storedTask(task!.id)).notes).toBe("original");
  });

  test("validação: corpo inválido é 400 e nada é gravado", async () => {
    as("u-a");
    const before = (await getTasks()).tasks.length;
    expect((await create({ title: "   ", dueDate: "2026-12-10" })).response.status).toBe(400);
    expect((await create({ title: "x", dueDate: "31/12/2026" })).response.status).toBe(400);
    expect((await create({ title: "x".repeat(501), dueDate: "2026-12-10" })).response.status).toBe(400);
    expect((await create("{não é json")).response.status).toBe(400);
    // userId no corpo é ignorado: a tarefa é sempre do usuário da sessão.
    const forged = await create({ title: "forjada", dueDate: "2026-12-10", userId: "u-b" });
    expect(forged.response.status).toBe(201);
    expect((await storedTask(forged.task!.id)).userId).toBe("u-a");
    expect((await getTasks()).tasks.length).toBe(before + 1);

    const { task } = await create({ title: "editar", dueDate: "2026-12-10" });
    expect((await patch(task!.id, {})).response.status).toBe(400);
    expect((await patch(task!.id, { done: "sim" })).response.status).toBe(400);
    expect((await patch(task!.id, { title: "" })).response.status).toBe(400);
    expect((await patch("nao-e-uuid", { done: true })).response.status).toBe(404);
    expect((await remove("nao-e-uuid")).status).toBe(404);
    expect((await storedTask(task!.id)).title).toBe("editar");
  });

  test("isolamento: B não lê, não edita e não apaga tarefa de A", async () => {
    as("u-a");
    const { task } = await create({ title: "segredo de A", dueDate: "2026-12-11" });
    const id = task!.id;

    as("u-b");
    const { tasks } = await getTasks();
    expect(tasks.some((t) => t.id === id)).toBe(false);
    expect(tasks.every((t) => t.title !== "segredo de A")).toBe(true);

    const edited = await patch(id, { title: "invadido", done: true });
    expect(edited.response.status).toBe(404);
    expect(edited.task).toBeUndefined();
    expect((await remove(id)).status).toBe(404);

    const stored = await storedTask(id);
    expect(stored).toMatchObject({ userId: "u-a", title: "segredo de A", done: false, doneAt: null });

    // O 404 de "de outro usuário" é igual ao de "não existe".
    expect((await patch(crypto.randomUUID(), { done: true })).response.status).toBe(404);

    as("u-a");
    expect((await getTasks()).tasks.some((t) => t.id === id)).toBe(true);
  });

  test("done define e limpa doneAt; concluir de novo mantém a data", async () => {
    as("u-a");
    const { task } = await create({ title: "concluir", dueDate: "2026-12-12" });
    const done = await patch(task!.id, { done: true });
    expect(done.response.status).toBe(200);
    expect(done.response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(done.task!.done).toBe(true);
    expect(done.task!.doneAt).not.toBeNull();
    expect(Math.abs(Date.parse(done.task!.doneAt!) - Date.now())).toBeLessThan(60_000);

    const again = await patch(task!.id, { done: true, title: "concluir (editada)" });
    expect(again.task!.doneAt).toBe(done.task!.doneAt);
    expect(again.task!.title).toBe("concluir (editada)");

    const reopened = await patch(task!.id, { done: false });
    expect(reopened.task).toMatchObject({ done: false, doneAt: null });
    expect((await storedTask(task!.id)).doneAt).toBeNull();
  });

  test("lista: abertas primeiro por prazo; concluídas pelo período do prazo", async () => {
    const now = Date.now();
    const late = await insertTask("u-c", { title: "aberta tarde", dueDate: "2026-12-20" });
    const early = await insertTask("u-c", { title: "aberta cedo", dueDate: "2026-12-01" });
    const recent = await insertTask("u-c", { title: "concluída há 29 dias", dueDate: "2026-11-01", doneAt: new Date(now - 29 * DAY_MS) });
    const old = await insertTask("u-c", { title: "concluída há 90 dias", dueDate: "2026-10-01", doneAt: new Date(now - 90 * DAY_MS) });

    as("u-c");
    const { response, tasks } = await getTasks();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    // Sem período: todas as concluídas (mais recentes primeiro), por mais antigas que sejam.
    expect(tasks.map((t) => t.id)).toEqual([early, late, recent, old]);
    // Linhas gravadas sem a coluna (como as anteriores à migration) recebem o default "".
    expect(tasks.every((t) => t.notes === "")).toBe(true);

    // Com período: concluídas só com prazo dentro dele; as em aberto vêm sempre.
    const october = await getTasks("?from=2026-10-01&to=2026-10-31");
    expect(october.tasks.map((t) => t.id)).toEqual([early, late, old]);

    const invalid = await getTasks("?from=ontem");
    expect(invalid.response.status).toBe(400);
  });

  test(`limite de ${MAX_OPEN_TASKS} abertas: criar e reabrir recebem 409`, async () => {
    const doneId = await insertTask("u-c", { title: "concluída", dueDate: "2026-12-01", doneAt: new Date() });
    const { rows } = await db.query<{ n: string }>(
      `select count(*)::text as n from personal_task where "userId" = 'u-c' and not done`,
    );
    await db.query(
      `insert into personal_task (id, "userId", title, "dueDate", "updatedAt")
       select gen_random_uuid()::text, 'u-c', 'carga ' || g, '2027-01-01', now()
       from generate_series(1, $1::int) g`,
      [MAX_OPEN_TASKS - Number(rows[0].n)],
    );

    as("u-c");
    const blocked = await create({ title: "uma a mais", dueDate: "2027-01-02" });
    expect(blocked.response.status).toBe(409);
    expect((await patch(doneId, { done: false })).response.status).toBe(409);
    expect((await storedTask(doneId)).done).toBe(true);
    // Editar sem reabrir continua permitido; outro usuário não é afetado.
    expect((await patch(doneId, { title: "renomeada" })).response.status).toBe(200);
    as("u-b");
    expect((await create({ title: "de B", dueDate: "2027-01-02" })).response.status).toBe(201);
  });

  test("excluir: 204 para o dono e depois 404", async () => {
    as("u-a");
    const { task } = await create({ title: "apagar", dueDate: "2026-12-13" });
    const response = await remove(task!.id);
    expect(response.status).toBe(204);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await storedTask(task!.id)).toBeUndefined();
    expect((await remove(task!.id)).status).toBe(404);
    expect((await patch(task!.id, { done: true })).response.status).toBe(404);
  });

  test("excluir o usuário apaga as tarefas dele (cascade)", async () => {
    as("u-gone");
    const { task } = await create({ title: "órfã?", dueDate: "2026-12-14" });
    await db.query(`delete from "user" where id = 'u-gone'`);
    expect(await storedTask(task!.id)).toBeUndefined();
  });
});
