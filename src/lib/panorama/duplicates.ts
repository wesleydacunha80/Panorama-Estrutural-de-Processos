import { normalizeName } from "./headcount";
import type { Action, Area, PanoramaData, Process } from "./types";

const areaKey = (area: Area) => normalizeName(area.name);
const processKey = (process: Process) =>
  JSON.stringify([process.areaId, normalizeName(process.name)]);
const actionKey = (action: Action) =>
  JSON.stringify([
    action.processId,
    normalizeName(action.problem),
    normalizeName(action.action),
    action.responsibles.map(normalizeName),
    action.startDate,
    action.dueDate,
  ]);

/** Primeiro item incluído por `isCandidate` que repete a chave de outro item. */
function findDuplicate<T extends { id: string }>(
  items: T[],
  key: (item: T) => string,
  isCandidate: (item: T) => boolean,
): T | undefined {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return items.find((item) => isCandidate(item) && (counts.get(key(item)) ?? 0) > 1);
}

/**
 * Motivo da recusa quando o envio cria um cadastro repetido, ou `null`.
 * Só olha o que é novo (ou mudou de nome/área): repetições que já estavam salvas
 * não impedem as outras edições, e reenviar o mesmo documento é sempre aceito.
 */
export function duplicateDenied(current: PanoramaData, next: PanoramaData): string | null {
  const areaKeys = new Map(current.areas.map((area) => [area.id, areaKey(area)]));
  const area = findDuplicate(
    next.areas,
    areaKey,
    (item) => areaKeys.get(item.id) !== areaKey(item),
  );
  if (area) return `Já existe uma área chamada "${area.name}".`;

  const processKeys = new Map(
    current.processes.map((process) => [process.id, processKey(process)]),
  );
  const process = findDuplicate(
    next.processes,
    processKey,
    (item) => processKeys.get(item.id) !== processKey(item),
  );
  if (process) return `Já existe um processo "${process.name}" nesta área.`;

  // Ações: só as novas. Textos iguais com datas diferentes são permitidos.
  const actionIds = new Set(current.actions.map((action) => action.id));
  const action = findDuplicate(next.actions, actionKey, (item) => !actionIds.has(item.id));
  if (action) return "Esta ação já foi cadastrada neste processo, com as mesmas datas.";

  return null;
}
