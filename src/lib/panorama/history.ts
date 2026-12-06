import type { Action, Area, PanoramaData, Process } from "@/lib/panorama/types";

/** Retenção padrão do histórico de alterações (dias). */
export const DEFAULT_HISTORY_DAYS = 30;

export type HistoryEntity = "action" | "process" | "area";
export type HistoryKind = "create" | "update" | "delete";

/** Uma alteração de um item numa gravação (o que vai para `change_log`). */
export type DocumentChange = {
  entity: HistoryEntity;
  entityId: string;
  kind: HistoryKind;
  areaId: string | null;
  processId: string | null;
  before: unknown;
  after: unknown;
};

/** Linha do histórico como a API devolve para a tela. */
export type HistoryEntry<T = unknown> = {
  id: string;
  at: string;
  userName: string;
  entity: HistoryEntity;
  entityId: string;
  kind: HistoryKind;
  before: T | null;
  after: T | null;
};

/** JSON estável (chaves em ordem) para comparar versões sem falso positivo. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Processo sem o carimbo `updatedAt`: só ele mudar não é uma alteração. */
function processContent(process: Process) {
  const { updatedAt: _updatedAt, ...rest } = process;
  void _updatedAt;
  return rest;
}

function diffList<T extends { id: string }>(
  entity: HistoryEntity,
  before: T[],
  after: T[],
  scopeOf: (item: T) => { areaId: string | null; processId: string | null },
  content: (item: T) => unknown = (item) => item,
): DocumentChange[] {
  const previous = new Map(before.map((item) => [item.id, item]));
  const next = new Map(after.map((item) => [item.id, item]));
  const changes: DocumentChange[] = [];

  for (const [id, item] of next) {
    const old = previous.get(id);
    if (!old) {
      changes.push({ entity, entityId: id, kind: "create", ...scopeOf(item), before: null, after: item });
    } else if (stable(content(old)) !== stable(content(item))) {
      changes.push({ entity, entityId: id, kind: "update", ...scopeOf(item), before: old, after: item });
    }
  }
  for (const [id, old] of previous) {
    if (!next.has(id)) {
      changes.push({ entity, entityId: id, kind: "delete", ...scopeOf(old), before: old, after: null });
    }
  }
  return changes;
}

/** O que mudou entre duas versões do documento, item a item. */
export function diffDocuments(before: PanoramaData, after: PanoramaData): DocumentChange[] {
  return [
    ...diffList<Area>("area", before.areas, after.areas, (area) => ({
      areaId: area.id,
      processId: null,
    })),
    ...diffList<Process>(
      "process",
      before.processes,
      after.processes,
      (process) => ({ areaId: process.areaId, processId: process.id }),
      processContent,
    ),
    ...diffList<Action>("action", before.actions, after.actions, (action) => ({
      areaId: action.areaId,
      processId: action.processId,
    })),
  ];
}

/** Rótulos dos campos de uma ação (os mesmos do formulário e do grid). */
export const ACTION_FIELD_LABELS: Record<string, string> = {
  areaId: "Área",
  processId: "Processo",
  problem: "Problema / oportunidade",
  action: "Ação proposta",
  responsibles: "Responsáveis",
  priority: "Prioridade",
  status: "Status",
  startDate: "Início",
  dueDate: "Prazo",
  progress: "% concluído",
  notes: "Observações / evidências",
  steps: "Etapas",
};

const PROCESS_FIELD_LABELS: Record<string, string> = {
  name: "Nome",
  areaId: "Área",
  status: "Status operacional",
  dimensions: "Dimensões",
  manager: "Gestor",
  scope: "Escopo",
  icon: "Ícone",
};

const AREA_FIELD_LABELS: Record<string, string> = {
  name: "Nome",
  color: "Cor",
};

export const FIELD_LABELS: Record<HistoryEntity, Record<string, string>> = {
  action: ACTION_FIELD_LABELS,
  process: PROCESS_FIELD_LABELS,
  area: AREA_FIELD_LABELS,
};

export const ENTITY_LABELS: Record<HistoryEntity, string> = {
  action: "Ação",
  process: "Processo",
  area: "Área",
};

export const KIND_LABELS: Record<HistoryKind, string> = {
  create: "Criou",
  update: "Alterou",
  delete: "Excluiu",
};

/** Campos que mudaram entre duas versões de um item (na ordem do formulário). */
export function changedFields(
  entity: HistoryEntity,
  before: unknown,
  after: unknown,
): string[] {
  if (!before || !after) return [];
  const a = before as Record<string, unknown>;
  const b = after as Record<string, unknown>;
  return Object.keys(FIELD_LABELS[entity]).filter((key) => stable(a[key]) !== stable(b[key]));
}

/** Campos de uma ação que mudaram entre duas versões (na ordem do formulário). */
export function changedActionFields(before: Action | null, after: Action | null): string[] {
  return changedFields("action", before, after);
}

/** Nome legível do item numa linha do histórico. */
export function entryTitle(entry: HistoryEntry): string {
  const item = (entry.after ?? entry.before ?? {}) as Record<string, unknown>;
  const text = entry.entity === "action" ? item.action || item.problem : item.name;
  return typeof text === "string" && text.trim() ? text.trim() : "Sem nome";
}
