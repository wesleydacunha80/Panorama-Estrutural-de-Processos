import type { Prisma } from "@/generated/prisma/client";
import {
  DONE_VISIBLE_DAYS,
  type PersonalTask,
  type PersonalTaskUpdate,
} from "@/lib/panorama/personal-tasks";

/**
 * Regras puras das tarefas pessoais (sem banco), usadas por
 * `src/app/api/tarefas`. As rotas filtram toda consulta pelo `userId` da sessão.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Colunas devolvidas ao cliente (nunca o `userId`). */
export const personalTaskSelect = {
  id: true,
  title: true,
  notes: true,
  dueDate: true,
  done: true,
  doneAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PersonalTaskSelect;

export type PersonalTaskRow = {
  id: string;
  title: string;
  notes: string;
  dueDate: string;
  done: boolean;
  doneAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toPersonalTask(row: PersonalTaskRow): PersonalTask {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    dueDate: row.dueDate,
    done: row.done,
    doneAt: row.doneAt ? row.doneAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Concluídas antes deste instante saem da lista. */
export function doneVisibleSince(now: Date): Date {
  return new Date(now.getTime() - DONE_VISIBLE_DAYS * DAY_MS);
}

/** Filtro da listagem: em aberto + concluídas recentes, só do usuário. */
export function visibleTasksWhere(userId: string, now: Date): Prisma.PersonalTaskWhereInput {
  return {
    userId,
    OR: [{ done: false }, { done: true, doneAt: { gte: doneVisibleSince(now) } }],
  };
}

/** Ordem da listagem: em aberto primeiro, depois prazo, criação e id (determinística). */
export const visibleTasksOrderBy: Prisma.PersonalTaskOrderByWithRelationInput[] = [
  { done: "asc" },
  { dueDate: "asc" },
  { createdAt: "asc" },
  { id: "asc" },
];

/**
 * Dados do UPDATE a partir do corpo validado. `done` define ou limpa `doneAt`;
 * marcar de novo uma tarefa já concluída mantém a data original.
 */
export function personalTaskUpdateData(
  update: PersonalTaskUpdate,
  currentlyDone: boolean,
  now: Date,
): Prisma.PersonalTaskUpdateManyMutationInput {
  const data: Prisma.PersonalTaskUpdateManyMutationInput = {};
  if (update.title !== undefined) data.title = update.title;
  if (update.notes !== undefined) data.notes = update.notes;
  if (update.dueDate !== undefined) data.dueDate = update.dueDate;
  if (update.done !== undefined) {
    data.done = update.done;
    if (!update.done) data.doneAt = null;
    else if (!currentlyDone) data.doneAt = now;
  }
  return data;
}

/** Reabrir uma concluída conta no limite de tarefas em aberto. */
export function reopens(update: PersonalTaskUpdate, currentlyDone: boolean) {
  return update.done === false && currentlyDone;
}

export const NO_STORE = { "Cache-Control": "private, no-store" } as const;

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}
