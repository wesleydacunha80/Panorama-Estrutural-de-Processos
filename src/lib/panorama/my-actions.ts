import { isActionOverdue } from "./action-status";
import { stepResponsibles } from "./responsibles";
import { isStepLate } from "./steps";
import type { Action, ActionStep } from "./types";

/**
 * Regras da tela "Minhas tarefas" (ações e etapas): o que é "meu" e em que aba cada item cai.
 *
 * O responsável é texto livre (não há vínculo com a conta), então a comparação
 * é pelo nome:
 * 1. Normaliza os dois lados: sem acento, sem caixa, espaços colapsados e sem
 *    pontuação nas pontas ("  JOÃO  da Silva " = "joao da silva").
 * 2. Nomes iguais casam.
 * 3. Se os dois lados têm pelo menos dois nomes, casam também quando o primeiro
 *    e o último coincidem ("Maria Souza" = "Maria Aparecida de Souza"). Só o
 *    primeiro nome nunca basta: "Maria" sozinho não casa com ninguém.
 *
 * Itens:
 * - Etapa: entra quando o responsável dela é o usuário; etapa sem responsável
 *   é do responsável da ação.
 * - Ação: entra quando o usuário é o responsável e nenhuma das etapas dela já
 *   entrou na lista (ação sem etapas, ou com todas delegadas a outras pessoas).
 *   Com etapas na lista, são elas que mostram o que falta fazer.
 *
 * Abas:
 * - Concluídas: ação concluída ou etapa marcada como feita (ou de ação concluída).
 * - Atrasadas: não concluída e prazo antes de hoje.
 * - Próximas: o resto, por prazo; sem prazo no fim.
 */

export type MyItemKind = "action" | "step";
export type MyItemTab = "proximas" | "atrasadas" | "concluidas";

export type MyItem = {
  /** Único na lista: `action:<id>` ou `step:<actionId>:<stepId>`. */
  key: string;
  kind: MyItemKind;
  title: string;
  /** AAAA-MM-DD ou vazio (sem prazo). */
  dueDate: string;
  done: boolean;
  overdue: boolean;
  action: Action;
  step?: ActionStep;
};

/** "  JOÃO  da Silva. " → "joao da silva". */
export function normalizePersonName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Comparador de nomes pronto para muitas chamadas (normaliza o usuário uma vez). */
export function personMatcher(userName: string): (responsible: string) => boolean {
  const user = normalizePersonName(userName);
  if (!user) return () => false;
  const userParts = user.split(" ");
  const userKey =
    userParts.length >= 2 ? `${userParts[0]} ${userParts[userParts.length - 1]}` : null;

  return (responsible) => {
    const other = normalizePersonName(responsible);
    if (!other) return false;
    if (other === user) return true;
    if (!userKey) return false;
    const parts = other.split(" ");
    if (parts.length < 2) return false;
    return `${parts[0]} ${parts[parts.length - 1]}` === userKey;
  };
}

/** Ações e etapas do usuário, ainda sem ordem. */
export function collectMyItems(
  actions: Action[],
  userName: string,
  today: string,
): MyItem[] {
  const isMine = personMatcher(userName);
  const items: MyItem[] = [];

  for (const action of actions) {
    const actionDone = action.status === "concluida";
    const ownsAction = action.responsibles.some(isMine);
    let stepsAdded = 0;

    for (const step of action.steps) {
      if (!stepResponsibles(step, action).some(isMine)) continue;
      const done = step.done || actionDone;
      items.push({
        key: `step:${action.id}:${step.id}`,
        kind: "step",
        title: step.title,
        dueDate: step.dueDate ?? "",
        done,
        overdue: !done && Boolean(step.dueDate) && isStepLate(step, today),
        action,
        step,
      });
      stepsAdded += 1;
    }

    if (ownsAction && stepsAdded === 0) {
      items.push({
        key: `action:${action.id}`,
        kind: "action",
        title: action.action,
        dueDate: action.dueDate ?? "",
        done: actionDone,
        overdue: isActionOverdue(action, today),
        action,
      });
    }
  }

  return items;
}

/** Ações do plano em que o usuário é responsável (com ou sem etapas). */
export function collectMyActionItems(
  actions: Action[],
  userName: string,
  today: string,
): MyItem[] {
  const isMine = personMatcher(userName);
  return actions
    .filter((action) => action.responsibles.some(isMine))
    .map((action) => {
      const done = action.status === "concluida";
      return {
        key: `action:${action.id}`,
        kind: "action" as const,
        title: action.action,
        dueDate: action.dueDate ?? "",
        done,
        overdue: isActionOverdue(action, today),
        action,
      };
    });
}

/** Etapas em que o usuário é responsável (etapa sem responsável é do da ação). */
export function collectMyStepItems(
  actions: Action[],
  userName: string,
  today: string,
): MyItem[] {
  const isMine = personMatcher(userName);
  const items: MyItem[] = [];
  for (const action of actions) {
    const actionDone = action.status === "concluida";
    for (const step of action.steps) {
      if (!stepResponsibles(step, action).some(isMine)) continue;
      const done = step.done || actionDone;
      items.push({
        key: `step:${action.id}:${step.id}`,
        kind: "step",
        title: step.title,
        dueDate: step.dueDate ?? "",
        done,
        overdue: !done && Boolean(step.dueDate) && isStepLate(step, today),
        action,
        step,
      });
    }
  }
  return items;
}

export function myItemTab(item: Pick<MyItem, "done" | "overdue">): MyItemTab {
  if (item.done) return "concluidas";
  if (item.overdue) return "atrasadas";
  return "proximas";
}

/** Prazo crescente, sem prazo no fim; empate pelo título. */
function byDueAsc(a: MyItem, b: MyItem) {
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate.localeCompare(b.dueDate);
  }
  return a.title.localeCompare(b.title, "pt-BR");
}

/**
 * Itens separados por aba. Próximas e Atrasadas: prazo mais próximo (ou mais
 * antigo) primeiro. Concluídas: prazo mais recente primeiro (não há data de
 * conclusão salva).
 */
export function groupMyItems(items: MyItem[]): Record<MyItemTab, MyItem[]> {
  const groups: Record<MyItemTab, MyItem[]> = {
    proximas: [],
    atrasadas: [],
    concluidas: [],
  };
  for (const item of items) groups[myItemTab(item)].push(item);
  groups.proximas.sort(byDueAsc);
  groups.atrasadas.sort(byDueAsc);
  groups.concluidas.sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return b.dueDate.localeCompare(a.dueDate);
    }
    return byDueAsc(a, b);
  });
  return groups;
}
