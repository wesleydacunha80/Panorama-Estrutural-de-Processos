import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getPanoramaAccess } from "@/lib/panorama/server/access";

/**
 * Sugestões para o campo "Responsável" da ação: todos os usuários ativos. Só o
 * nome, sem id, e-mail nem perfil. Exige poder criar ou editar ações e poder
 * editar algo na área pedida.
 */

const querySchema = z.object({ area: z.string().trim().min(1).max(200) });

export async function GET(request: Request) {
  const access = await getPanoramaAccess();
  if (!access) {
    return Response.json({ error: "Não autenticado." }, { status: 401 });
  }
  if (!access.action.create && !access.action.update) {
    return Response.json({ error: "Acesso negado." }, { status: 403 });
  }

  const parsed = querySchema.safeParse({
    area: new URL(request.url).searchParams.get("area") ?? undefined,
  });
  if (!parsed.success) {
    return Response.json({ error: "Informe a área." }, { status: 400 });
  }
  const { area } = parsed.data;
  // Perfil com escopo restrito só consulta áreas onde pode editar algo (mesma
  // regra de `editableScope`): área limitada a processos vale o nível de cada
  // processo; senão, o da área. "Só visualizar" não recebe a lista.
  if (access.scope !== "all") {
    let canEdit = false;
    if (access.areaIds.has(area)) {
      const areaProcessIds = (
        await prisma.process.findMany({ where: { areaId: area }, select: { id: true } })
      ).map((row) => row.id);
      const selected = areaProcessIds.filter((id) => access.processIds.has(id));
      canEdit = selected.length
        ? selected.some((id) => !access.viewOnlyProcessIds.has(id))
        : !access.viewOnlyAreaIds.has(area);
    }
    if (!canEdit) {
      return Response.json({ error: "Acesso negado." }, { status: 403 });
    }
  }

  // Todos os usuários ativos, de qualquer área: a ação pode ter responsável de
  // fora da área. `banned` é opcional: nulo também conta como conta ativa.
  const users = await prisma.user.findMany({
    where: { OR: [{ banned: false }, { banned: null }] },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 2000,
    select: { name: true },
  });

  return Response.json(
    { names: users.map((user) => user.name.trim()).filter(Boolean) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
