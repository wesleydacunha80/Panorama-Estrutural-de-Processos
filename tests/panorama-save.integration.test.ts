import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";
import type { Action, PanoramaData, Process } from "@/lib/panorama/types";

/**
 * Integração do salvamento do Panorama com PostgreSQL real: cria um banco
 * temporário, aplica as migrations e chama os handlers PATCH/PUT de verdade
 * (só sessão, cache do Next e tempo real são simulados). Mede as linhas
 * efetivamente escritas pelo `xmin` do Postgres (muda a cada INSERT/UPDATE).
 *
 * Pré-requisito: TEST_DATABASE_URL (ou Postgres em localhost:5432 com usuário
 * que possa criar bancos). Sem ele o teste é pulado, com aviso.
 */

const baseDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/postgres";
const testDbName = `panorama_save_${crypto.randomUUID().replaceAll("-", "")}`;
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

const hasPostgres = await withClient(baseDatabaseUrl, (c) => c.query("select 1"))
  .then(() => true)
  .catch(() => false);
if (!hasPostgres) {
  console.warn(`[panorama-save.integration] pulado: Postgres indisponível em ${new URL(baseDatabaseUrl).host}`);
}

// Simulações: sessão de admin, cache do Next e tempo real.
mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({
  cacheLife() {},
  cacheTag() {},
  revalidateTag() {},
  updateTag() {},
}));
mock.module("@/lib/realtime", () => ({ emitRealtimeEvent() {} }));
// `after` (histórico gravado depois da resposta): fora do Next não há escopo de
// requisição; guarda a tarefa para os testes esperarem antes de conferir.
const afterTasks: Promise<unknown>[] = [];
mock.module("next/server", () => ({
  after(task: (() => unknown) | Promise<unknown>) {
    afterTasks.push(Promise.resolve(typeof task === "function" ? task() : task));
  },
}));
async function settleAfterTasks() {
  await Promise.all(afterTasks.splice(0));
}

type Route = typeof import("@/app/api/panorama/route");
let route: Route;
let db: Client;

const at = "2026-01-01T00:00:00.000Z";
const makeProcess = (id: string, areaId: string): Process => ({
  id,
  name: `Processo ${id}`,
  areaId,
  status: "ok",
  dimensions: ["d1", "d2"],
  icon: "",
  manager: "",
  scope: "",
  updatedAt: at,
});
const action = (id: string, processId: string, areaId: string): Action => ({
  id,
  processId,
  areaId,
  problem: "p",
  action: `Ação ${id}`,
  responsibles: ["Fulano"],
  priority: "media",
  status: "pendente",
  startDate: "2026-01-01",
  dueDate: "2026-12-31",
  progress: 0,
  notes: "",
  steps: [
    { id: `${id}-s1`, title: "Etapa 1", responsibles: [], dueDate: "2026-06-01", done: false, notes: "" },
    { id: `${id}-s2`, title: "Etapa 2", responsibles: [], dueDate: "2026-07-01", done: false, notes: "" },
  ],
  createdAt: at,
});

function seedDocument(): PanoramaData {
  const areas = [
    { id: "a1", name: "Área 1", color: "#111" },
    { id: "a2", name: "Área 2", color: "#222" },
  ];
  const processes = Array.from({ length: 40 }, (_, i) => makeProcess(`p${i}`, i < 20 ? "a1" : "a2"));
  const actions = Array.from({ length: 300 }, (_, i) => {
    const p = processes[i % processes.length];
    return action(`A-${String(i).padStart(3, "0")}`, p.id, p.areaId);
  });
  return { areas, processes, actions, updatedAt: at };
}

const TABLES = ["area", "process", "process_dimension", "action", "action_step"] as const;

/** xmin de cada linha das tabelas do documento: muda quando a linha é escrita. */
async function snapshot() {
  const rows = new Map<string, string>();
  for (const table of TABLES) {
    const result = await db.query<{ k: string; x: string }>(
      `select ctid::text || '|' || row_to_json(t)::text as k, xmin::text as x from "${table}" t`,
    );
    for (const row of result.rows) rows.set(`${table}:${row.k}`, row.x);
  }
  return rows;
}

/** Linhas inseridas/alteradas entre dois snapshots (por tabela). */
function writesBetween(before: Map<string, string>, after: Map<string, string>) {
  const counts: Record<string, number> = {};
  for (const [key, xmin] of after) {
    if (before.get(key) !== xmin) {
      const table = key.slice(0, key.indexOf(":"));
      counts[table] = (counts[table] ?? 0) + 1;
    }
  }
  return counts;
}

async function rowCounts() {
  const counts: Record<string, number> = {};
  for (const table of TABLES) {
    const result = await db.query<{ n: string }>(`select count(*)::text as n from "${table}"`);
    counts[table] = Number(result.rows[0].n);
  }
  return counts;
}

async function rowCountsOf(data: PanoramaData) {
  return {
    area: data.areas.length,
    process: data.processes.length,
    process_dimension: data.processes.reduce((n, p) => n + p.dimensions.length, 0),
    action: data.actions.length,
    action_step: data.actions.reduce((n, a) => n + a.steps.length, 0),
  };
}

async function changeLogCount() {
  await settleAfterTasks();
  const result = await db.query<{ n: string }>(`select count(*)::text as n from "change_log"`);
  return Number(result.rows[0].n);
}

async function currentState() {
  const response = await route.GET();
  return (await response.json()) as { data: PanoramaData; updatedAt: string };
}

function request(method: "PATCH" | "PUT", body: unknown) {
  const handler = method === "PATCH" ? route.PATCH : route.PUT;
  return handler(
    new Request("http://localhost/api/panorama", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

describe.skipIf(!hasPostgres)("salvamento do Panorama (Postgres real)", () => {
  beforeAll(async () => {
    await withClient(baseDatabaseUrl, (c) => c.query(`create database "${testDbName}"`));
    db = new Client({ connectionString: testDatabaseUrl });
    await db.connect();
    const dir = join(globalThis.process.cwd(), "prisma", "migrations");
    for (const name of (await readdir(dir)).filter((n) => /^\d/.test(n)).sort()) {
      await db.query(await readFile(join(dir, name, "migration.sql"), "utf8"));
    }

    globalThis.process.env.DATABASE_URL = testDatabaseUrl;
    const { panoramaPermissions } = await import("@/lib/permissions");
    const accessRules = await import("@/lib/panorama/access-rules");
    mock.module("@/lib/panorama/server/access", () => ({
      ...accessRules,
      getPanoramaAccess: async () => ({
        ...panoramaPermissions("admin"),
        userId: "u-test",
        userName: "Teste",
        areaIds: new Set<string>(),
        processIds: new Set<string>(),
        viewOnlyAreaIds: new Set<string>(),
        viewOnlyProcessIds: new Set<string>(),
      }),
    }));
    route = await import("@/app/api/panorama/route");

    // Carga inicial (banco vazio → documento grande) pelo PUT legado.
    const empty = await currentState();
    const seeded = await request("PUT", { ...seedDocument(), baseUpdatedAt: empty.updatedAt });
    expect(seeded.status).toBe(200);
  }, 60_000);

  afterAll(async () => {
    if (!hasPostgres) return;
    const { prisma } = await import("@/lib/prisma");
    await prisma.$disconnect();
    await db?.end();
    await withClient(baseDatabaseUrl, (c) =>
      c.query(`drop database if exists "${testDbName}" with (force)`),
    );
  });

  test("o documento salvo volta igual na leitura", async () => {
    const { data } = await currentState();
    expect(data.areas).toHaveLength(2);
    expect(data.processes).toHaveLength(40);
    expect(data.actions).toHaveLength(300);
    expect(data.actions.flatMap((a) => a.steps)).toHaveLength(600);
  });

  test("PATCH de uma ação escreve 1 linha (antes: o documento inteiro)", async () => {
    const state = await currentState();
    const target = state.data.actions.find((a) => a.id === "A-007")!;
    const before = await snapshot();
    const historyBefore = await changeLogCount();
    const response = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      actions: { upsert: [{ ...target, notes: "editado" }] },
    });
    expect(response.status).toBe(200);
    const writes = writesBetween(before, await snapshot());
    expect(writes).toEqual({ action: 1 });
    // Histórico: uma linha, só da ação alterada.
    expect((await changeLogCount()) - historyBefore).toBe(1);
    const after = await currentState();
    expect(after.data.actions.find((a) => a.id === "A-007")?.notes).toBe("editado");
    expect(after.updatedAt).not.toBe(state.updatedAt);
  });

  test("PATCH de uma etapa regrava só as etapas daquela ação", async () => {
    const state = await currentState();
    const target = state.data.actions.find((a) => a.id === "A-010")!;
    const before = await snapshot();
    const response = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      actions: {
        upsert: [{ ...target, steps: target.steps.map((s, i) => (i === 0 ? { ...s, done: true } : s)) }],
      },
    });
    expect(response.status).toBe(200);
    const writes = writesBetween(before, await snapshot());
    // As 2 etapas da ação (a ação muda o % calculado pelas etapas).
    expect(writes.action_step).toBe(2);
    expect(writes.action ?? 0).toBeLessThanOrEqual(1);
    expect(writes.process ?? 0).toBe(0);
    expect(writes.area ?? 0).toBe(0);
  });

  test("PUT legado com o documento inteiro sem mudança não escreve nada", async () => {
    const state = await currentState();
    const before = await snapshot();
    const response = await request("PUT", { ...state.data, baseUpdatedAt: state.updatedAt });
    expect(response.status).toBe(200);
    expect(writesBetween(before, await snapshot())).toEqual({});
    expect((await currentState()).updatedAt).toBe(state.updatedAt);
  });

  test("PATCH vazio é recusado e documento vazio nunca é gravado", async () => {
    const state = await currentState();
    const emptyPatch = await request("PATCH", { baseUpdatedAt: state.updatedAt });
    expect(emptyPatch.status).toBe(400);

    const before = await snapshot();
    const emptyPut = await request("PUT", {
      areas: [],
      processes: [],
      actions: [],
      updatedAt: at,
      baseUpdatedAt: state.updatedAt,
    });
    expect(emptyPut.status).toBe(400);
    expect(writesBetween(before, await snapshot())).toEqual({});
    expect((await currentState()).data.actions).toHaveLength(300);
  });

  test("excluir área com processos é recusado (sem cascata silenciosa)", async () => {
    const state = await currentState();
    const before = await snapshot();
    const response = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      areas: { remove: ["a2"] },
    });
    expect(response.status).toBe(409);
    expect(writesBetween(before, await snapshot())).toEqual({});
    expect(await rowCounts()).toEqual(await rowCountsOf(state.data));
  });

  test("reenvio: base antiga + patch já aplicado confirma sem escrever; o seguinte recebe 409", async () => {
    const state = await currentState();
    const target = state.data.actions.find((a) => a.id === "A-020")!;
    const first = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      actions: { upsert: [{ ...target, notes: "reenvio" }] },
    });
    expect(first.status).toBe(200);
    const saved = await currentState();

    // Mesmo envio de novo (a resposta "se perdeu"): base antiga, conteúdo já salvo.
    const before = await snapshot();
    const resent = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      actions: { upsert: [{ ...target, notes: "reenvio" }] },
    });
    expect(resent.status).toBe(200);
    expect(((await resent.json()) as { resent?: boolean }).resent).toBe(true);
    expect(writesBetween(before, await snapshot())).toEqual({});
    expect((await currentState()).updatedAt).toBe(saved.updatedAt);

    // Outra alteração com a mesma base antiga: recusada, nada gravado.
    const other = state.data.actions.find((a) => a.id === "A-021")!;
    const stale = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      actions: { upsert: [{ ...other, notes: "não pode" }] },
    });
    expect(stale.status).toBe(409);
    expect((await currentState()).data.actions.find((a) => a.id === "A-021")?.notes).toBe("");
  });

  test("concorrência: dois PATCH com a mesma base → um 200 e um 409", async () => {
    const state = await currentState();
    const [x, y] = ["A-030", "A-031"].map((id) => state.data.actions.find((a) => a.id === id)!);
    const responses = await Promise.all([
      request("PATCH", { baseUpdatedAt: state.updatedAt, actions: { upsert: [{ ...x, notes: "x" }] } }),
      request("PATCH", { baseUpdatedAt: state.updatedAt, actions: { upsert: [{ ...y, notes: "y" }] } }),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const after = await currentState();
    const notes = ["A-030", "A-031"].map((id) => after.data.actions.find((a) => a.id === id)?.notes);
    expect(notes.filter((n) => n === "x" || n === "y")).toHaveLength(1);
  });

  test("só dimensão: regrava o processo (updatedAt) e as dimensões dele", async () => {
    const state = await currentState();
    const target = state.data.processes.find((p) => p.id === "p3")!;
    const before = await snapshot();
    const historyBefore = await changeLogCount();
    const response = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      processes: { upsert: [{ ...target, dimensions: ["d1"], updatedAt: "2026-05-05T00:00:00.000Z" }] },
    });
    expect(response.status).toBe(200);
    expect(writesBetween(before, await snapshot())).toEqual({ process: 1, process_dimension: 1 });
    // Histórico: uma linha por item alterado (não o documento inteiro).
    expect((await changeLogCount()) - historyBefore).toBe(1);
    const saved = (await currentState()).data.processes.find((p) => p.id === "p3")!;
    expect(saved.dimensions).toEqual(["d1"]);
    expect(saved.updatedAt).toBe("2026-05-05T00:00:00.000Z");
  });

  test("base antiga é recusada com 409", async () => {
    const state = await currentState();
    const target = state.data.actions[0];
    const response = await request("PATCH", {
      baseUpdatedAt: "2020-01-01T00:00:00.000Z",
      actions: { upsert: [{ ...target, notes: "conflito" }] },
    });
    expect(response.status).toBe(409);
  });

  test("criar e excluir uma ação escreve só ela e suas etapas", async () => {
    const state = await currentState();
    const before = await snapshot();
    const created = await request("PATCH", {
      baseUpdatedAt: state.updatedAt,
      actions: { upsert: [action("A-900", "p0", "a1")] },
    });
    expect(created.status).toBe(200);
    expect(writesBetween(before, await snapshot())).toEqual({ action: 1, action_step: 2 });

    const next = await currentState();
    const removed = await request("PATCH", {
      baseUpdatedAt: next.updatedAt,
      actions: { remove: ["A-900"] },
    });
    expect(removed.status).toBe(200);
    const final = await currentState();
    expect(final.data.actions.some((a) => a.id === "A-900")).toBe(false);
    expect(final.data.actions).toHaveLength(300);
  });
});
