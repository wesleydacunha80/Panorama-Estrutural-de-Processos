import { prisma } from "@/lib/prisma";
import { getPanoramaAccess } from "@/lib/panorama/server/access";
import {
  MAX_OPEN_TASKS,
  personalTaskIdSchema,
  personalTaskUpdateSchema,
} from "@/lib/panorama/personal-tasks";
import {
  NO_STORE,
  json,
  personalTaskSelect,
  personalTaskUpdateData,
  reopens,
  toPersonalTask,
} from "@/lib/panorama/server/personal-tasks";

/**
 * Edita ou exclui uma tarefa pessoal. Tarefa inexistente ou de outro usuário
 * recebe o mesmo 404 (nunca 403, para não revelar que existe).
 */

type Context = { params: Promise<{ id: string }> };

const notFound = () => json({ error: "Tarefa não encontrada." }, 404);

export async function PATCH(request: Request, { params }: Context) {
  const access = await getPanoramaAccess();
  if (!access) return json({ error: "Não autenticado." }, 401);

  const id = personalTaskIdSchema.safeParse((await params).id);
  if (!id.success) return notFound();

  const parsed = personalTaskUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? "Tarefa inválida.", issues: parsed.error.issues },
      400,
    );
  }

  const where = { id: id.data, userId: access.userId };
  const current = await prisma.personalTask.findFirst({ where, select: { done: true } });
  if (!current) return notFound();

  if (reopens(parsed.data, current.done)) {
    const open = await prisma.personalTask.count({ where: { userId: access.userId, done: false } });
    if (open >= MAX_OPEN_TASKS) {
      return json(
        { error: `Limite de ${MAX_OPEN_TASKS} tarefas em aberto. Conclua ou exclua algumas.` },
        409,
      );
    }
  }

  // `where` com o dono também no UPDATE: a posse é garantida no próprio comando.
  const [row] = await prisma.personalTask.updateManyAndReturn({
    where,
    data: personalTaskUpdateData(parsed.data, current.done, new Date()),
    select: personalTaskSelect,
  });
  if (!row) return notFound();
  return json({ task: toPersonalTask(row) });
}

export async function DELETE(_request: Request, { params }: Context) {
  const access = await getPanoramaAccess();
  if (!access) return json({ error: "Não autenticado." }, 401);

  const id = personalTaskIdSchema.safeParse((await params).id);
  if (!id.success) return notFound();

  const { count } = await prisma.personalTask.deleteMany({
    where: { id: id.data, userId: access.userId },
  });
  if (!count) return notFound();
  return new Response(null, { status: 204, headers: NO_STORE });
}
