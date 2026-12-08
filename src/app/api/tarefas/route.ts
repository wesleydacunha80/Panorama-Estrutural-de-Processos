import { prisma } from "@/lib/prisma";
import { getPanoramaAccess } from "@/lib/panorama/server/access";
import {
  MAX_DONE_VISIBLE,
  MAX_OPEN_TASKS,
  personalTaskCreateSchema,
  personalTaskRangeSchema,
} from "@/lib/panorama/personal-tasks";
import {
  doneTasksWhere,
  json,
  personalTaskSelect,
  toPersonalTask,
  visibleTasksOrderBy,
} from "@/lib/panorama/server/personal-tasks";

/**
 * Tarefas pessoais ("Minhas tarefas"). Qualquer usuário logado e ativo; cada um
 * só lê e cria as próprias (toda consulta filtra pelo `userId` da sessão).
 */

export async function GET(request: Request) {
  const access = await getPanoramaAccess();
  if (!access) return json({ error: "Não autenticado." }, 401);

  const params = new URL(request.url).searchParams;
  const range = personalTaskRangeSchema.safeParse({
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  });
  if (!range.success) return json({ error: "Período inválido." }, 400);

  // Duas consultas com teto: as em aberto (limitadas por MAX_OPEN_TASKS) e as
  // concluídas com prazo no período do filtro (as MAX_DONE_VISIBLE mais recentes).
  const [open, done] = await Promise.all([
    prisma.personalTask.findMany({
      where: { userId: access.userId, done: false },
      orderBy: visibleTasksOrderBy,
      take: MAX_OPEN_TASKS,
      select: personalTaskSelect,
    }),
    prisma.personalTask.findMany({
      where: doneTasksWhere(access.userId, range.data),
      orderBy: [{ doneAt: "desc" }, { id: "asc" }],
      take: MAX_DONE_VISIBLE,
      select: personalTaskSelect,
    }),
  ]);
  return json({ tasks: [...open, ...done].map(toPersonalTask) });
}

export async function POST(request: Request) {
  const access = await getPanoramaAccess();
  if (!access) return json({ error: "Não autenticado." }, 401);

  const parsed = personalTaskCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? "Tarefa inválida.", issues: parsed.error.issues },
      400,
    );
  }

  // Trava contra abuso, não atômica: POSTs simultâneos perto do limite podem
  // ultrapassá-lo pelo número de requisições em paralelo.
  const open = await prisma.personalTask.count({ where: { userId: access.userId, done: false } });
  if (open >= MAX_OPEN_TASKS) {
    return json(
      { error: `Limite de ${MAX_OPEN_TASKS} tarefas em aberto. Conclua ou exclua algumas.` },
      409,
    );
  }

  const row = await prisma.personalTask.create({
    data: {
      id: crypto.randomUUID(),
      userId: access.userId,
      title: parsed.data.title,
      notes: parsed.data.notes,
      dueDate: parsed.data.dueDate,
    },
    select: personalTaskSelect,
  });
  return json({ task: toPersonalTask(row) }, 201);
}
