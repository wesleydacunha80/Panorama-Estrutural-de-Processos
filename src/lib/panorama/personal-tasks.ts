import { z } from "zod";

/**
 * Tarefas pessoais da tela "Minhas tarefas" (reuniões do dia a dia): uma
 * observação com data para realizar, marcada pelo check. Cada tarefa pertence
 * a um único usuário; ninguém mais a vê ou altera (exceto um admin enquanto
 * impersona esse usuário, que age como ele em todo o app).
 *
 * Contrato da API (validação compartilhada cliente/servidor):
 * - GET    /api/tarefas?from=&to= → { tasks: PersonalTask[] } (em aberto + concluídas com prazo no
 *                                  período; sem período, as MAX_DONE_VISIBLE concluídas mais recentes)
 * - POST   /api/tarefas        → body PersonalTaskCreate → 201 { task }
 * - PATCH  /api/tarefas/:id    → body PersonalTaskUpdate → { task } (404 se não for do usuário)
 * - DELETE /api/tarefas/:id    → 204 (404 se não for do usuário)
 */

export const MAX_TASK_TITLE_LENGTH = 500;
export const MAX_TASK_NOTES_LENGTH = 2000;
/** Tarefas em aberto por usuário (trava contra abuso). */
export const MAX_OPEN_TASKS = 1000;
/** Teto de concluídas devolvidas pelo GET (as concluídas mais recentes do período). */
export const MAX_DONE_VISIBLE = 200;

export type PersonalTask = {
  id: string;
  title: string;
  /** Observações livres (detalhes, contexto da reunião); "" = sem observação. */
  notes: string;
  /** AAAA-MM-DD. */
  dueDate: string;
  done: boolean;
  /** ISO; null enquanto em aberto. */
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// O PostgreSQL recusa NUL em TEXT: sem isto viraria erro 500 em vez de 400.
function noNul(value: string) {
  return !value.includes("\u0000");
}
const title = z
  .string()
  .trim()
  .min(1, "Escreva a tarefa.")
  .max(MAX_TASK_TITLE_LENGTH, `Use até ${MAX_TASK_TITLE_LENGTH} caracteres.`)
  .refine((value) => noNul(value), "Texto inválido.");
const dueDate = z.iso.date("Informe uma data válida.");
const notes = z
  .string()
  .trim()
  .max(MAX_TASK_NOTES_LENGTH, `Use até ${MAX_TASK_NOTES_LENGTH} caracteres nas observações.`)
  .refine(noNul, "Texto inválido.");

/** `notes` é opcional (clientes antigos não enviam): vira "". */
export const personalTaskCreateSchema = z.object({ title, dueDate, notes: notes.default("") });
export type PersonalTaskCreate = z.input<typeof personalTaskCreateSchema>;

export const personalTaskUpdateSchema = z
  .object({ title, dueDate, notes, done: z.boolean() })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: "Nada a alterar." });
export type PersonalTaskUpdate = z.infer<typeof personalTaskUpdateSchema>;

/** Período do prazo (filtro do topo) para as concluídas do GET; vazio = sem limite. */
export const personalTaskRangeSchema = z.object({
  from: z.union([z.literal(""), dueDate]).default(""),
  to: z.union([z.literal(""), dueDate]).default(""),
});
export type PersonalTaskRange = z.infer<typeof personalTaskRangeSchema>;

export type PersonalTaskGroups = {
  atrasadas: PersonalTask[];
  hoje: PersonalTask[];
  proximas: PersonalTask[];
  concluidas: PersonalTask[];
};

/**
 * Grupos da aba Tarefas. Em aberto por data (mais antiga primeiro; empate pela
 * criação). Concluídas: as mais recentes primeiro.
 */
export function groupPersonalTasks(tasks: PersonalTask[], today: string): PersonalTaskGroups {
  const groups: PersonalTaskGroups = { atrasadas: [], hoje: [], proximas: [], concluidas: [] };
  for (const task of tasks) {
    if (task.done) groups.concluidas.push(task);
    else if (task.dueDate < today) groups.atrasadas.push(task);
    else if (task.dueDate === today) groups.hoje.push(task);
    else groups.proximas.push(task);
  }
  const byDate = (a: PersonalTask, b: PersonalTask) =>
    a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt);
  groups.atrasadas.sort(byDate);
  groups.hoje.sort(byDate);
  groups.proximas.sort(byDate);
  groups.concluidas.sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  return groups;
}

/** Ids gerados pelo servidor (uuid); recusa qualquer outra coisa na URL. */
export const personalTaskIdSchema = z.uuid();
