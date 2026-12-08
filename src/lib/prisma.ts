import "dotenv/config";
import { PrismaLibSql } from "@prisma/adapter-libsql";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is not set");
}

/**
 * SQLite/libSQL hoje; PostgreSQL automaticamente quando DATABASE_URL usar
 * `postgres://` ou `postgresql://`. Para migrar de vez:
 *   1. trocar `provider` em prisma/schema.prisma para "postgresql"
 *   2. `bun run db:generate` e `bunx prisma migrate deploy`
 * Nenhuma consulta ou modelo precisa mudar.
 */
const isPostgres = /^postgres(?:ql)?:\/\//i.test(databaseUrl);
/**
 * Pool do `pg`. No Prisma 7 valem os padrões do driver, não os do Prisma 6, e a
 * documentação recomenda reproduzir os do v6 (docs: "Connection pool (Prisma ORM v7)"):
 * - `idleTimeoutMillis` 5 min (padrão do pg: 10 s). Cada reconexão com o banco
 *   remoto (TLS) custava ~2 s depois de uma pausa: salvamento 6 s frio x 2,8 s.
 * - `connectionTimeoutMillis` (padrão do pg: 0 = espera para sempre). 10 s em vez
 *   dos 5 s do v6: conectar a este banco leva ~2 s e, no pg, o prazo inclui a
 *   espera por uma conexão livre no pool.
 * - `min` 2 e `keepAlive`: depois de 5 min parado ainda sobram 2 conexões abertas,
 *   e a rede não as derruba por inatividade. `max` fica no padrão (10).
 */
const adapter = isPostgres
  ? new PrismaPg({
      connectionString: databaseUrl,
      idleTimeoutMillis: 5 * 60_000,
      connectionTimeoutMillis: 10_000,
      min: 2,
      keepAlive: true,
    })
  : new PrismaLibSql({ url: databaseUrl });

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
