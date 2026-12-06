import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "pg";

/**
 * Integração de ponta a ponta: sobe o app (`next start`) contra um banco
 * PostgreSQL temporário, criado e removido por este teste.
 *
 * Pré-requisitos:
 *  - Postgres acessível: `bun run db:up` (docker-compose) ou TEST_DATABASE_URL
 *    apontando para um servidor onde o usuário possa criar bancos;
 *  - build de produção: `bun run build`.
 * Sem eles o teste é pulado (com aviso), para não quebrar `bun test` em máquinas
 * sem Docker.
 */

const port = 3107;
const origin = `http://127.0.0.1:${port}`;
const codespaceName = "codespace-teste";
const codespaceDomain = "app.github.dev";
const codespaceOrigin = `https://${codespaceName}-${port}.${codespaceDomain}`;
const adminEmail = `admin-${crypto.randomUUID()}@example.com`;
const adminPassword = "senha-admin-123";
const baseDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  "postgresql://panorama:panorama@localhost:5432/panorama?schema=public";
const testDbName = `panorama_test_${crypto.randomUUID().replaceAll("-", "")}`;
const testDatabaseUrl = withDatabase(baseDatabaseUrl, testDbName);

function withDatabase(url: string, database: string) {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/** Conexão administrativa (banco base) para criar/remover o banco de teste. */
async function withAdminClient<T>(run: (client: Client) => Promise<T>) {
  const client = new Client({ connectionString: baseDatabaseUrl });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function postgresAvailable() {
  try {
    await withAdminClient((client) => client.query("select 1"));
    return true;
  } catch {
    return false;
  }
}

const hasBuild = existsSync(join(process.cwd(), ".next", "BUILD_ID"));
const hasPostgres = await postgresAvailable();
const skipReason = !hasPostgres
  ? `Postgres indisponível em ${new URL(baseDatabaseUrl).host} (rode \`bun run db:up\` ou defina TEST_DATABASE_URL)`
  : !hasBuild
    ? "build de produção ausente (rode `bun run build`)"
    : null;
if (skipReason) console.warn(`[auth.integration] pulado: ${skipReason}`);

/** Variáveis comuns ao seed, às migrations e ao servidor de teste. */
const testEnv = {
  ...process.env,
  DATABASE_URL: testDatabaseUrl,
  // Sem Redis no teste: cache e rate limit em memória.
  REDIS_URL: "",
};

async function run(command: string[], env: Record<string, string | undefined>) {
  const child = Bun.spawn(command, {
    cwd: process.cwd(),
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stdout, stderr };
}

let server: ReturnType<typeof Bun.spawn>;
let requestIp = 1;
let adminCookie = "";
let userCookie = "";
let createdUserId = "";
const userEmail = `usuario-${crypto.randomUUID()}@example.com`;

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt++) {
    try {
      const response = await fetch(`${origin}/api/auth/ok`);
      if (response.ok) return;
    } catch {
      // servidor ainda subindo
    }
    await Bun.sleep(250);
  }
  throw new Error("O servidor de testes não iniciou a tempo");
}

async function browserPost(
  path: string,
  body: object,
  headers: Record<string, string> = {},
) {
  return fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      // IP distinto por requisição evita o rate limit entre os testes.
      "X-Forwarded-For": `10.0.0.${requestIp++}`,
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-Mode": "cors",
      ...headers,
    },
    body: JSON.stringify(body),
    redirect: "manual",
  });
}

beforeAll(async () => {
  if (skipReason) return;
  await withAdminClient((client) => client.query(`CREATE DATABASE "${testDbName}"`));

  const migrate = await run(
    [process.execPath, "x", "prisma", "migrate", "deploy"],
    testEnv,
  );
  if (migrate.exitCode !== 0) {
    throw new Error(`Migrations falharam: ${migrate.stdout} ${migrate.stderr}`);
  }

  // Seed cria o primeiro admin usando auth.api.createUser (sem sessão).
  const seed = await run([process.execPath, "prisma/seed.ts"], {
    ...testEnv,
    ADMIN_EMAIL: adminEmail,
    ADMIN_PASSWORD: adminPassword,
    ADMIN_NAME: "Admin de Teste",
  });
  if (seed.exitCode !== 0) throw new Error(`Seed falhou: ${seed.stdout} ${seed.stderr}`);
  expect(seed.stdout).toContain("Admin criado");

  server = Bun.spawn(
    [
      "node",
      "node_modules/next/dist/bin/next",
      "start",
      "--port",
      String(port),
    ],
    {
      cwd: process.cwd(),
      env: {
        ...testEnv,
        // Better Auth desativa a checagem de origem com NODE_ENV=test.
        NODE_ENV: "production",
        BETTER_AUTH_URL: `http://localhost:${port}`,
        CODESPACE_NAME: codespaceName,
        GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: codespaceDomain,
      },
      stdout: "ignore",
      stderr: "ignore",
    },
  );

  await waitForServer();
}, 120_000);

afterAll(async () => {
  if (skipReason) return;
  server?.kill();
  await server?.exited;
  await withAdminClient((client) =>
    client.query(`DROP DATABASE IF EXISTS "${testDbName}" WITH (FORCE)`),
  );
}, 30_000);

describe.skipIf(Boolean(skipReason))("seed + admin (integração como browser)", () => {
  test("health check responde", async () => {
    const response = await fetch(`${origin}/api/auth/ok`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  test("cliente usa origem atual e tem o plugin admin", async () => {
    const source = await readFile(
      join(process.cwd(), "src/lib/auth-client.ts"),
      "utf8",
    );
    expect(source).toContain("createAuthClient");
    // Na web não há baseURL (usa a origem da página); só o desktop (bearer) define uma.
    expect(source.match(/baseURL\s*:/g)).toHaveLength(1);
    expect(source).toMatch(/USE_BEARER_AUTH\s*\?\s*\{\s*baseURL:\s*API_BASE_URL/);
    expect(source).toContain("adminClient(");
  });

  test("cadastro público está desabilitado", async () => {
    const response = await browserPost("/api/auth/sign-up/email", {
      name: "Qualquer pessoa",
      email: `publico-${crypto.randomUUID()}@example.com`,
      password: "senha123456",
    });
    expect(response.status).toBe(400);
  });

  test("admin não autenticado não pode criar usuários", async () => {
    const response = await browserPost("/api/auth/admin/create-user", {
      name: "Usuário",
      email: `sem-sessao-${crypto.randomUUID()}@example.com`,
      password: "senha123456",
    });
    expect(response.status).toBe(401);
  });

  test("admin faz sign-in a partir da URL do Codespace", async () => {
    const response = await browserPost(
      "/api/auth/sign-in/email",
      { email: adminEmail, password: adminPassword },
      { Origin: codespaceOrigin },
    );
    expect(response.status).toBe(200);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toBeTruthy();
    expect(response.headers.get("set-cookie")).toContain("Secure");
    adminCookie = cookie!;
  });

  test("admin cria conta de usuário com role user", async () => {
    const response = await browserPost(
      "/api/auth/admin/create-user",
      {
        name: "Usuário comum",
        email: userEmail,
        password: "senha123456",
        role: "user",
      },
      { Cookie: adminCookie },
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.user.email).toBe(userEmail);
    expect(data.user.role).toBe("user");
    createdUserId = data.user.id;
  });

  test("usuário comum não pode criar contas", async () => {
    const signIn = await browserPost("/api/auth/sign-in/email", {
      email: userEmail,
      password: "senha123456",
    });
    expect(signIn.status).toBe(200);
    userCookie = signIn.headers.get("set-cookie")!.split(";")[0];

    const response = await browserPost(
      "/api/auth/admin/create-user",
      {
        name: "Outro",
        email: `negado-${crypto.randomUUID()}@example.com`,
        password: "senha123456",
      },
      { Cookie: userCookie },
    );
    expect(response.status).toBe(403);
  });

  test("sessão do usuário criado é válida", async () => {
    const response = await fetch(`${origin}/api/auth/get-session`, {
      headers: { Cookie: userCookie },
    });
    expect(response.status).toBe(200);
    expect((await response.json()).user.email).toBe(userEmail);
  });

  test("usuário comum pode acessar /user/dashboard", async () => {
    const response = await fetch(`${origin}/user/dashboard`, {
      redirect: "manual",
      headers: { Cookie: userCookie, Accept: "text/html" },
    });
    // Com cookie o proxy deixa passar; o conteúdo é montado no cliente (SessionGate).
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toContain("Carregando...");
  });

  test("usuário anônimo não pode acessar /user/dashboard", async () => {
    const response = await fetch(`${origin}/user/dashboard`, {
      redirect: "manual",
      headers: { Accept: "text/html" },
    });
    // Sem cookie a rota protegida responde com redirect para /sign-in.
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/sign-in");
  });

  test("usuário comum não pode listar usuários (dados de /admin)", async () => {
    // /admin é protegido no cliente (SessionGate → /user/dashboard, ver
    // tests/session-access.test.ts); a barreira real é a API de usuários.
    const denied = await fetch(`${origin}/api/admin/users`, {
      headers: { Cookie: userCookie },
    });
    expect(denied.status).toBe(403);

    const allowed = await fetch(`${origin}/api/admin/users`, {
      headers: { Cookie: adminCookie },
    });
    expect(allowed.status).toBe(200);
    const data = await allowed.json();
    expect(data.users.map((user: { email: string }) => user.email)).toContain(userEmail);
  });

  test("admin redefine a senha de um usuário", async () => {
    const response = await browserPost(
      "/api/auth/admin/set-user-password",
      { userId: createdUserId, newPassword: "nova-senha-123" },
      { Cookie: adminCookie },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });

    const oldPassword = await browserPost("/api/auth/sign-in/email", {
      email: userEmail,
      password: "senha123456",
    });
    expect(oldPassword.status).toBe(401);

    const newPassword = await browserPost("/api/auth/sign-in/email", {
      email: userEmail,
      password: "nova-senha-123",
    });
    expect(newPassword.status).toBe(200);
  });

  test("usuário comum não pode alterar a senha de outro usuário", async () => {
    const response = await browserPost(
      "/api/auth/admin/set-user-password",
      { userId: createdUserId, newPassword: "senha-invadida-123" },
      { Cookie: userCookie },
    );
    expect(response.status).toBe(403);
  });

  test("origem https://localhost funciona (port-forward)", async () => {
    const response = await browserPost(
      "/api/auth/sign-in/email",
      { email: adminEmail, password: adminPassword },
      { Origin: `https://localhost:${port}` },
    );
    expect(response.status).toBe(200);
  });

  test("origem não confiável é rejeitada (CSRF)", async () => {
    const response = await browserPost(
      "/api/auth/sign-in/email",
      { email: adminEmail, password: adminPassword },
      {
        Origin: "https://evil.example",
        "Sec-Fetch-Site": "cross-site",
      },
    );
    expect(response.status).toBe(403);
    expect((await response.json()).message).toBe("Invalid origin");
  });

  test("seed é idempotente", async () => {
    const seed = await run([process.execPath, "prisma/seed.ts"], {
      ...testEnv,
      ADMIN_EMAIL: adminEmail,
      ADMIN_PASSWORD: adminPassword,
      ADMIN_NAME: "Admin de Teste",
    });
    expect(seed.exitCode).toBe(0);
    expect(seed.stdout).toContain("já existe");
  });

  test("admin autenticado acessa /admin", async () => {
    const response = await fetch(`${origin}/admin`, {
      redirect: "manual",
      headers: { Cookie: adminCookie, Accept: "text/html" },
    });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>Usuários");
  });

  test("sign-out invalida a sessão do admin", async () => {
    const signOut = await browserPost("/api/auth/sign-out", {}, {
      Cookie: adminCookie,
    });
    expect(signOut.status).toBe(200);

    const session = await fetch(`${origin}/api/auth/get-session`, {
      headers: { Cookie: adminCookie },
    });
    expect(await session.json()).toBeNull();
  });

  test("página /admin exige login e /sign-up não existe", async () => {
    const admin = await fetch(`${origin}/admin`, { redirect: "manual" });
    // O Proxy redireciona rotas protegidas sem sessão para /sign-in.
    expect(admin.status).toBe(307);
    expect(admin.headers.get("location")).toContain("/sign-in");

    const signUp = await fetch(`${origin}/sign-up`, { redirect: "manual" });
    expect(signUp.status).toBe(404);
  });
});
