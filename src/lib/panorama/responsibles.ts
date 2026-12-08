/**
 * Responsáveis de ações e etapas: uma lista de nomes (texto livre ou usuários
 * cadastrados). Etapa com lista vazia segue os responsáveis da ação.
 */

/** Máximo de responsáveis por ação/etapa e tamanho de cada nome. */
export const MAX_RESPONSIBLES = 20;
export const MAX_RESPONSIBLE_LENGTH = 200;
/** Texto legado ("Ana, Bruno"): cabe a lista inteira unida por ", ". */
export const MAX_LEGACY_RESPONSIBLE_LENGTH = MAX_RESPONSIBLES * (MAX_RESPONSIBLE_LENGTH + 2);

/** Vírgula e ponto e vírgula separam nomes: nunca ficam dentro de um nome. */
const SEPARATORS = /[,;]/;

const keyOf = (name: string) => name.toLocaleLowerCase("pt-BR");

/**
 * Forma única de qualquer lista: separa por vírgula/ponto e vírgula, junta
 * espaços (inclusive quebras de linha), descarta vazios e repetidos (sem
 * diferenciar maiúsculas) e respeita os limites de quantidade e tamanho.
 */
export function normalizeResponsibles(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names) {
    for (const part of raw.split(SEPARATORS)) {
      const name = part.replace(/\s+/g, " ").trim().slice(0, MAX_RESPONSIBLE_LENGTH).trim();
      if (!name || seen.has(keyOf(name))) continue;
      seen.add(keyOf(name));
      result.push(name);
      if (result.length === MAX_RESPONSIBLES) return result;
    }
  }
  return result;
}

/** Converte o formato antigo (um texto "Ana, Bruno") ou uma lista em lista normalizada. */
export function legacyResponsibles(value: unknown): string[] {
  if (Array.isArray(value)) {
    return normalizeResponsibles(value.filter((item): item is string => typeof item === "string"));
  }
  return typeof value === "string" ? normalizeResponsibles([value]) : [];
}

/**
 * Responsáveis de uma ação/etapa em qualquer formato. Usa a lista; se ela vier
 * vazia mas houver o texto antigo, usa o texto (linha gravada por um servidor
 * antigo durante o deploy ou após um rollback).
 */
export function readResponsibles(item: unknown): string[] {
  if (!item || typeof item !== "object") return [];
  const record = item as { responsibles?: unknown; responsible?: unknown };
  const list = legacyResponsibles(record.responsibles);
  return list.length ? list : legacyResponsibles(record.responsible);
}

/**
 * Documento recebido do servidor: lista normalizada em ações e etapas e sem o
 * texto legado `responsible` (que só existe para clientes antigos e, reenviado,
 * poderia passar do limite da validação).
 */
export function withResponsibleLists<
  T extends { actions: { steps: object[] }[] },
>(document: T): T {
  return {
    ...document,
    actions: document.actions.map((action) => {
      const { responsible: _legacy, ...rest } = action as typeof action & { responsible?: unknown };
      void _legacy;
      return {
        ...rest,
        responsibles: readResponsibles(action),
        steps: (action.steps ?? []).map((step) => {
          const { responsible: _stepLegacy, ...stepRest } = step as typeof step & {
            responsible?: unknown;
          };
          void _stepLegacy;
          return { ...stepRest, responsibles: readResponsibles(step) };
        }),
      };
    }),
  };
}

/** Texto para exibição, Excel e busca: "Ana, Bruno". */
export function formatResponsibles(names: readonly string[]): string {
  return names.join(", ");
}

/**
 * Etapas sem responsável recebem uma cópia dos responsáveis da ação (gravado
 * ao salvar pelo formulário da ação). Etapas com responsável ficam como estão.
 */
export function fillStepResponsibles<T extends { responsibles: string[] }>(
  steps: T[],
  actionResponsibles: readonly string[],
): T[] {
  if (!actionResponsibles.length) return steps;
  return steps.map((step) =>
    step.responsibles.length ? step : { ...step, responsibles: [...actionResponsibles] },
  );
}

/** Responsáveis efetivos da etapa: os dela ou, se vazia, os da ação. */
export function stepResponsibles(
  step: { responsibles: readonly string[] },
  action: { responsibles: readonly string[] },
): readonly string[] {
  return step.responsibles.length ? step.responsibles : action.responsibles;
}
