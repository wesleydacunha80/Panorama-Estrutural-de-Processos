import { connection } from "next/server";

/**
 * Health check público (Render `healthCheckPath` e Worker de failover da
 * Cloudflare). Não consulta o banco: todas as hospedagens usam o mesmo banco,
 * então uma falha nele não seria motivo para trocar de hospedagem. Só confirma
 * que o runtime do Next responde.
 *
 * O Worker usa HEAD (sem corpo, para gastar menos banda) e confere o marcador
 * no header `X-Health`; o GET devolve o mesmo marcador no corpo.
 */
const HEALTH_MARKER = "jolivan-health-v1";

const HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Health": HEALTH_MARKER,
};

export async function GET() {
  // cacheComponents: garante que a rota nunca seja pré-renderizada no build
  // (`export const dynamic` não é permitido com cacheComponents).
  await connection();
  return new Response(HEALTH_MARKER, { headers: HEADERS });
}

export async function HEAD() {
  await connection();
  return new Response(null, { headers: HEADERS });
}
