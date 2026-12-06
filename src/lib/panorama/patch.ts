import type { Action, Area, PanoramaData, Process } from "@/lib/panorama/types";

/**
 * Alteração parcial do Panorama (PATCH): só os itens criados/alterados e os ids
 * removidos. O cliente nunca envia o documento inteiro, então um documento vazio
 * (tela sem dados carregados) não tem como chegar ao banco.
 */
export type PanoramaPatch<A extends { id: string } = Action> = {
  areas?: { upsert?: Area[]; remove?: string[]; order?: string[] };
  processes?: { upsert?: Process[]; remove?: string[] };
  actions?: { upsert?: A[]; remove?: string[] };
};

type Entity = { id: string };

function changedItems<T extends Entity>(previous: T[], next: T[]) {
  const before = new Map(previous.map((item) => [item.id, item]));
  const upsert = next.filter((item) => {
    const saved = before.get(item.id);
    return !saved || (saved !== item && JSON.stringify(saved) !== JSON.stringify(item));
  });
  const kept = new Set(next.map((item) => item.id));
  const remove = previous.filter((item) => !kept.has(item.id)).map((item) => item.id);
  return { upsert, remove };
}

function applyItems<T extends Entity>(
  items: T[],
  change: { upsert?: T[]; remove?: string[] } | undefined,
): T[] {
  if (!change) return items;
  const removed = new Set(change.remove ?? []);
  const upserts = new Map((change.upsert ?? []).map((item) => [item.id, item]));
  const result: T[] = [];
  for (const item of items) {
    if (removed.has(item.id)) continue;
    const updated = upserts.get(item.id);
    result.push(updated ?? item);
    upserts.delete(item.id);
  }
  for (const item of upserts.values()) {
    if (!removed.has(item.id)) result.push(item);
  }
  return result;
}

function reorder<T extends Entity>(items: T[], order: string[] | undefined): T[] {
  if (!order?.length) return items;
  const position = new Map(order.map((id, index) => [id, index]));
  return [...items].sort(
    (a, b) =>
      (position.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
      (position.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

function sameIds(a: Entity[], b: Entity[]) {
  return a.length === b.length && a.every((item, index) => item.id === b[index].id);
}

/** Aplica a alteração parcial sobre um documento. */
export function applyPanoramaPatch<
  A extends { id: string },
  D extends { areas: Area[]; processes: Process[]; actions: A[] },
>(document: D, patch: PanoramaPatch<A>): D {
  return {
    ...document,
    areas: reorder(applyItems(document.areas, patch.areas), patch.areas?.order),
    processes: applyItems(document.processes, patch.processes),
    actions: applyItems(document.actions, patch.actions),
  };
}

/** Diferença entre dois documentos, no formato do PATCH (só o que mudou). */
export function buildPanoramaPatch(previous: PanoramaData, next: PanoramaData): PanoramaPatch {
  const patch: PanoramaPatch = {};
  const areas = changedItems(previous.areas, next.areas);
  const processes = changedItems(previous.processes, next.processes);
  const actions = changedItems(previous.actions, next.actions);

  const areaChange: NonNullable<PanoramaPatch["areas"]> = {};
  if (areas.upsert.length) areaChange.upsert = areas.upsert;
  if (areas.remove.length) areaChange.remove = areas.remove;
  // A ordem das áreas é gravada: envia só se ela mudou.
  if (!sameIds(applyItems(previous.areas, areas), next.areas)) {
    areaChange.order = next.areas.map((area) => area.id);
  }
  if (Object.keys(areaChange).length) patch.areas = areaChange;

  if (processes.upsert.length || processes.remove.length) {
    patch.processes = {};
    if (processes.upsert.length) patch.processes.upsert = processes.upsert;
    if (processes.remove.length) patch.processes.remove = processes.remove;
  }
  if (actions.upsert.length || actions.remove.length) {
    patch.actions = {};
    if (actions.upsert.length) patch.actions.upsert = actions.upsert;
    if (actions.remove.length) patch.actions.remove = actions.remove;
  }
  return patch;
}

/** Nada a alterar. */
export function isEmptyPatch<A extends { id: string }>(patch: PanoramaPatch<A>): boolean {
  return (
    !patch.areas?.upsert?.length &&
    !patch.areas?.remove?.length &&
    !patch.areas?.order?.length &&
    !patch.processes?.upsert?.length &&
    !patch.processes?.remove?.length &&
    !patch.actions?.upsert?.length &&
    !patch.actions?.remove?.length
  );
}
