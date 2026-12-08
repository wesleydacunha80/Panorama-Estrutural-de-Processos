import { getPanoramaAccess, scopeStructure } from "@/lib/panorama/server/access";
import { getPanoramaStructure } from "@/lib/panorama/server/data";

/**
 * Só áreas e processos (id, nome, cor, área, ícone), recortados pelo escopo do usuário
 * com a mesma regra do GET de `/api/panorama`. Para telas que não precisam de
 * status nem do Plano de Ação (ex.: usuários): bem menor e sem o processamento
 * do documento inteiro.
 */
export async function GET() {
  const access = await getPanoramaAccess();
  if (!access) return Response.json({ error: "Não autenticado." }, { status: 401 });

  return Response.json({ data: scopeStructure(await getPanoramaStructure(), access) });
}
