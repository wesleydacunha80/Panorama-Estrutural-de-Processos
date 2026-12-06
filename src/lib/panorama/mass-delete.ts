import type { PanoramaData } from "@/lib/panorama/types";

/**
 * Trava contra exclusão em massa num único salvamento (incidente de 06/12/2026:
 * um documento vazio enviado por engano apagou o Panorama inteiro).
 *
 * A interface só exclui uma área sem processos, um processo por vez e ações em
 * lote; qualquer coisa além disso num único PUT é tratada como erro do cliente.
 */
export const MAX_AREAS_REMOVED = 1;
export const MAX_PROCESSES_REMOVED = 3;
/** Excluir TODAS as ações só é aceito quando havia poucas. */
export const MAX_ACTIONS_WHEN_CLEARING = 5;

type Doc = Pick<PanoramaData, "areas" | "processes" | "actions">;

function removedCount(before: { id: string }[], after: { id: string }[]) {
  const kept = new Set(after.map((item) => item.id));
  return before.filter((item) => !kept.has(item.id)).length;
}

/** Mensagem de recusa, ou `null` se o salvamento pode seguir. */
export function massDeleteDenied(current: Doc, next: Doc): string | null {
  const refuse =
    "Salvamento recusado por segurança: ele apagaria muitos itens de uma vez. Recarregue a página e tente de novo.";
  const hadData = current.areas.length + current.processes.length + current.actions.length > 0;
  const emptyNow = next.areas.length + next.processes.length + next.actions.length === 0;
  if (hadData && emptyNow) return refuse;
  if (removedCount(current.areas, next.areas) > MAX_AREAS_REMOVED) return refuse;
  if (removedCount(current.processes, next.processes) > MAX_PROCESSES_REMOVED) return refuse;
  if (
    current.actions.length > MAX_ACTIONS_WHEN_CLEARING &&
    next.actions.length === 0
  ) {
    return refuse;
  }
  return null;
}
