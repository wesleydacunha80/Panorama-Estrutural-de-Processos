// Exporta um dump do banco PostgreSQL (DATABASE_URL do .env).
//
//   bun run db:dump                      → backups/panorama-AAAAMMDD-HHMMSS.dump (formato custom)
//   bun run db:dump -- --sql             → .sql em texto puro (legível, restaura com psql)
//   bun run db:dump -- --out caminho.dump
//   bun run db:dump -- --url "postgresql://..."   (outro banco, ex.: produção)
//   bun run db:dump -- --data-only | --schema-only
//
// Onde roda o pg_dump, nesta ordem:
//   1. `pg_dump` instalado na máquina (PATH);
//   2. dentro do container `panorama-postgres` (docker-compose), se o banco é ele;
//   3. container temporário `postgres:17-alpine` (precisa só do Docker).
// A versão do pg_dump precisa ser >= à do servidor (use --image postgres:18-alpine se preciso).
//
// Restaurar:
//   formato custom:  pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" arquivo.dump
//   formato .sql:    psql "$DATABASE_URL" -f arquivo.sql
import "dotenv/config";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, statSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const CONTAINER = "panorama-postgres";

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}
const hasFlag = (name) => process.argv.includes(name);

const rawUrl = argValue("--url") ?? process.env.DATABASE_URL;
if (!rawUrl || !/^postgres(?:ql)?:\/\//i.test(rawUrl)) {
  console.error("DATABASE_URL (ou --url) precisa ser uma URL postgresql://...");
  process.exit(1);
}

const url = new URL(rawUrl);
const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
const host = url.hostname;
const port = url.port || "5432";
const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(host);

// Credenciais e conexão vão por variáveis PG* (não aparecem na linha de comando).
// `?schema=` é do Prisma; o libpq não aceita, então vira `--schema`.
const schema = url.searchParams.get("schema");
const pgEnv = {
  PGHOST: host,
  PGPORT: port,
  PGUSER: decodeURIComponent(url.username),
  PGPASSWORD: decodeURIComponent(url.password),
  PGDATABASE: database,
  ...(url.searchParams.get("sslmode") ? { PGSSLMODE: url.searchParams.get("sslmode") } : {}),
};

const asSql = hasFlag("--sql");
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const outFile = resolve(
  argValue("--out") ?? `backups/${database || "db"}-${stamp}.${asSql ? "sql" : "dump"}`,
);

const dumpArgs = [
  asSql ? "--format=plain" : "--format=custom",
  "--no-owner",
  "--no-privileges",
  ...(schema ? [`--schema=${schema}`] : []),
  ...(hasFlag("--data-only") ? ["--data-only"] : []),
  ...(hasFlag("--schema-only") ? ["--schema-only"] : []),
];

function commandExists(command, args = ["--version"]) {
  const result = spawnSync(command, args, { stdio: "ignore", shell: false });
  return result.status === 0;
}

function containerRunning(name) {
  const result = spawnSync("docker", ["inspect", "-f", "{{.State.Running}}", name], {
    encoding: "utf8",
  });
  return result.status === 0 && result.stdout.trim() === "true";
}

/**
 * pg_dump local: `PG_BIN`, a cópia portátil em %LOCALAPPDATA%\pgsql-tools\bin
 * (binários oficiais do PostgreSQL, sem instalação) ou o do PATH.
 */
function localPgDump() {
  const exe = process.platform === "win32" ? "pg_dump.exe" : "pg_dump";
  const dirs = [
    process.env.PG_BIN,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "pgsql-tools", "bin"),
  ].filter(Boolean);
  const found = dirs.map((dir) => join(dir, exe)).find((file) => existsSync(file));
  if (found) return found;
  return commandExists("pg_dump") ? "pg_dump" : null;
}

/** Monta o comando: pg_dump local ou via Docker. */
function resolveRunner() {
  const pgDump = hasFlag("--docker") ? null : localPgDump();
  if (pgDump) {
    return { label: `pg_dump local (${pgDump})`, command: pgDump, args: dumpArgs, env: pgEnv };
  }
  if (!commandExists("docker")) {
    console.error("Não achei o pg_dump nem o Docker. Instale o cliente do PostgreSQL ou o Docker.");
    process.exit(1);
  }

  // `-e VAR` sem valor: o Docker copia do ambiente deste processo.
  const envFlags = Object.keys(pgEnv).flatMap((key) => ["-e", key]);

  if (isLocalHost && containerRunning(CONTAINER)) {
    // Dentro do container do compose o banco está em localhost:5432.
    const env = { ...pgEnv, PGHOST: "localhost", PGPORT: "5432" };
    return {
      label: `container ${CONTAINER}`,
      command: "docker",
      args: ["exec", ...envFlags, CONTAINER, "pg_dump", ...dumpArgs],
      env,
    };
  }

  const image = argValue("--image") ?? "postgres:17-alpine";
  const network = [];
  const env = { ...pgEnv };
  if (isLocalHost) {
    if (process.platform === "linux") network.push("--network", "host");
    else env.PGHOST = "host.docker.internal";
  }
  return {
    label: `container temporário ${image}`,
    command: "docker",
    args: ["run", "--rm", ...network, ...envFlags, image, "pg_dump", ...dumpArgs],
    env,
  };
}

const runner = resolveRunner();
mkdirSync(dirname(outFile), { recursive: true });

console.log(`Banco: ${host}:${port}/${database}${schema ? ` (schema ${schema})` : ""}`);
console.log(`Usando: ${runner.label}`);

const output = createWriteStream(outFile);
const child = spawn(runner.command, runner.args, {
  env: { ...process.env, ...runner.env },
  stdio: ["ignore", "pipe", "inherit"],
});
child.stdout.pipe(output);

const exitCode = await new Promise((resolveExit) => {
  child.on("error", (error) => {
    console.error(error.message);
    resolveExit(1);
  });
  child.on("close", (code) => output.end(() => resolveExit(code ?? 1)));
});

if (exitCode !== 0) {
  try {
    unlinkSync(outFile);
  } catch {
    // nada a remover
  }
  console.error(`pg_dump falhou (código ${exitCode}). Nenhum arquivo foi gerado.`);
  process.exit(exitCode);
}

const size = statSync(outFile).size;
console.log(`Dump salvo em ${outFile} (${(size / 1024).toFixed(1)} KB)`);
