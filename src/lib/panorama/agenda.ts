import { daysUntil } from "./format";
import { collectMyActionItems, collectMyStepItems } from "./my-actions";
import type { PersonalTask } from "./personal-tasks";
import type { Action, ActionStep } from "./types";

/**
 * Agenda da tela "Minhas tarefas": ações do plano, etapas e tarefas pessoais
 * numa única lista por data (padrão "Próximos" de apps de tarefas), sem abas.
 */

export type AgendaKind = "action" | "step" | "task";
export const AGENDA_KINDS: AgendaKind[] = ["action", "step", "task"];

export type AgendaItem = {
  /** Único: `action:<id>`, `step:<actionId>:<stepId>` ou `task:<id>`. */
  key: string;
  kind: AgendaKind;
  title: string;
  /** AAAA-MM-DD ou vazio (sem prazo). */
  dueDate: string;
  done: boolean;
  overdue: boolean;
  action?: Action;
  step?: ActionStep;
  task?: PersonalTask;
};

export type AgendaBucket = "atrasadas" | "hoje" | "amanha" | "semana" | "depois" | "semPrazo";
export const AGENDA_BUCKETS: AgendaBucket[] = [
  "atrasadas",
  "hoje",
  "amanha",
  "semana",
  "depois",
  "semPrazo",
];

export function buildAgendaItems(
  actions: Action[],
  userName: string,
  tasks: PersonalTask[],
  today: string,
): AgendaItem[] {
  const fromPlan = [
    ...collectMyActionItems(actions, userName, today),
    ...collectMyStepItems(actions, userName, today),
  ].map(({ key, kind, title, dueDate, done, overdue, action, step }) => ({
    key,
    kind,
    title,
    dueDate,
    done,
    overdue,
    action,
    step,
  }));
  const fromTasks = tasks.map((task) => ({
    key: `task:${task.id}`,
    kind: "task" as const,
    title: task.title,
    dueDate: task.dueDate,
    done: task.done,
    overdue: !task.done && task.dueDate < today,
    task,
  }));
  return [...fromPlan, ...fromTasks];
}

/** Grupo de um item em aberto, pela data. */
export function agendaBucket(item: Pick<AgendaItem, "dueDate" | "overdue">, today: string): AgendaBucket {
  if (!item.dueDate) return "semPrazo";
  if (item.overdue) return "atrasadas";
  const days = daysUntil(item.dueDate, today);
  if (days < 0) return "atrasadas";
  if (days === 0) return "hoje";
  if (days === 1) return "amanha";
  if (days <= 7) return "semana";
  return "depois";
}

const KIND_ORDER: Record<AgendaKind, number> = { task: 0, step: 1, action: 2 };

/** Data crescente (sem prazo no fim); no mesmo dia: tarefas, etapas, ações; depois o título. */
export function compareAgenda(a: AgendaItem, b: AgendaItem): number {
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  }
  return KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.title.localeCompare(b.title, "pt-BR");
}

export type AgendaGroups = {
  open: Record<AgendaBucket, AgendaItem[]>;
  /** Concluídas, prazo mais recente primeiro. */
  done: AgendaItem[];
};

export function groupAgenda(items: AgendaItem[], today: string): AgendaGroups {
  const open = Object.fromEntries(AGENDA_BUCKETS.map((bucket) => [bucket, []])) as unknown as Record<
    AgendaBucket,
    AgendaItem[]
  >;
  const done: AgendaItem[] = [];
  for (const item of items) {
    if (item.done) done.push(item);
    else open[agendaBucket(item, today)].push(item);
  }
  for (const bucket of AGENDA_BUCKETS) open[bucket].sort(compareAgenda);
  done.sort((a, b) => -compareAgenda(a, b));
  return { open, done };
}

/** Abas de situação. "Em aberto" inclui as atrasadas (no grupo delas). */
export type AgendaStatus = "abertas" | "atrasadas" | "concluidas";

export function matchesStatus(item: Pick<AgendaItem, "done" | "overdue">, status: AgendaStatus) {
  if (status === "concluidas") return item.done;
  if (status === "atrasadas") return !item.done && item.overdue;
  return !item.done;
}

/** Concluídas aparecem, por padrão, só as da última semana. */
export const DONE_WINDOW_DAYS = 7;

/**
 * Dia de referência de um item concluído: a data de conclusão das tarefas
 * pessoais; ações e etapas não guardam quando foram concluídas, então vale o prazo.
 */
export function concludedOn(item: AgendaItem): string {
  if (item.task?.doneAt) {
    const date = new Date(item.task.doneAt);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 10);
  }
  return item.dueDate.slice(0, 10);
}

/** Concluída dentro dos últimos `days` dias (inclui hoje e datas futuras). */
export function withinDoneWindow(item: AgendaItem, today: string, days = DONE_WINDOW_DAYS) {
  const day = concludedOn(item);
  if (!day) return false;
  const [year, month, date] = today.split("-").map(Number);
  const start = new Date(year, month - 1, date - days);
  const from = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  return day >= from;
}

export type AgendaFilter = {
  /** Texto livre: título, ação da etapa ou processo (sem acento/caixa). */
  search: string;
  /** Período do prazo, AAAA-MM-DD; vazio = sem limite. Com período, itens sem prazo saem. */
  from: string;
  to: string;
  kinds: AgendaKind[];
};

export function normalizeSearch(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

/** Itens que passam na busca, no período e nos tipos (a situação é filtrada à parte). */
export function filterAgenda(
  items: AgendaItem[],
  filter: AgendaFilter,
  processName: (processId: string) => string,
): AgendaItem[] {
  const term = normalizeSearch(filter.search);
  const kinds = new Set(filter.kinds);
  const hasPeriod = Boolean(filter.from || filter.to);
  return items.filter((item) => {
    if (!kinds.has(item.kind)) return false;
    if (hasPeriod) {
      if (!item.dueDate) return false;
      const day = item.dueDate.slice(0, 10);
      if (filter.from && day < filter.from) return false;
      if (filter.to && day > filter.to) return false;
    }
    if (!term) return true;
    const haystack = [
      item.title,
      item.kind === "step" ? item.action?.action : "",
      item.action ? processName(item.action.processId) : "",
    ]
      .filter(Boolean)
      .join(" ");
    return normalizeSearch(haystack).includes(term);
  });
}

export type PeriodPreset = "qualquer" | "hoje" | "semana" | "mes" | "personalizado";

function shiftDay(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Intervalo (from/to) de um período pronto, a partir de hoje. */
export function presetRange(preset: Exclude<PeriodPreset, "personalizado">, today: string) {
  if (preset === "hoje") return { from: today, to: today };
  if (preset === "semana") return { from: today, to: shiftDay(today, 6) };
  if (preset === "mes") {
    const [year, month] = today.split("-").map(Number);
    const last = new Date(year, month, 0).getDate();
    return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(last).padStart(2, "0")}` };
  }
  return { from: "", to: "" };
}

/** Itens por dia (AAAA-MM-DD), já ordenados; itens sem prazo ficam de fora. */
export function agendaByDate(items: AgendaItem[]): Map<string, AgendaItem[]> {
  const byDate = new Map<string, AgendaItem[]>();
  for (const item of [...items].sort(compareAgenda)) {
    if (!item.dueDate) continue;
    const day = item.dueDate.slice(0, 10);
    const list = byDate.get(day);
    if (list) list.push(item);
    else byDate.set(day, [item]);
  }
  return byDate;
}

/**
 * Dias da grade do mês (semana começando na segunda), de 5 ou 6 semanas.
 * `month` = AAAA-MM.
 */
export function monthGrid(month: string): string[] {
  const [year, monthIndex] = month.split("-").map(Number);
  const first = new Date(year, monthIndex - 1, 1);
  // getDay: 0 = domingo. Recua até a segunda-feira.
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, monthIndex - 1, 1 - offset);
  const daysInMonth = new Date(year, monthIndex, 0).getDate();
  const weeks = Math.ceil((offset + daysInMonth) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${mm}-${dd}`;
  });
}

/** AAAA-MM somado de `delta` meses. */
export function shiftMonth(month: string, delta: number): string {
  const [year, monthIndex] = month.split("-").map(Number);
  const date = new Date(year, monthIndex - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}
