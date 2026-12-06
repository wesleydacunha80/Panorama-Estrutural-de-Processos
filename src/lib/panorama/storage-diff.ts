import type { Action, Area, PanoramaData, Process } from "@/lib/panorama/types";

/**
 * O que mudou entre o documento salvo e o novo, linha a linha, para gravar só
 * isso no banco (antes cada salvamento apagava e recriava o documento inteiro:
 * milhares de escritas por clique).
 */
export type StorageDiff = {
  areas: { created: (Area & { order: number })[]; updated: (Area & { order: number })[]; removed: string[] };
  processes: {
    created: Process[];
    updated: Process[];
    /** Processos (novos ou não) cujas dimensões devem ser regravadas. */
    dimensionsChanged: Process[];
    removed: string[];
  };
  actions: {
    created: Action[];
    updated: Action[];
    /** Ações (novas ou não) cujas etapas devem ser regravadas. */
    stepsChanged: Action[];
    removed: string[];
  };
};

/** Ids repetidos numa lista (o documento gravado não pode ter). */
export function duplicateIds(items: { id: string }[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) repeated.add(item.id);
    seen.add(item.id);
  }
  return [...repeated];
}

/**
 * `true` se algum processo aponta para área inexistente ou alguma ação para
 * área/processo inexistente. Com gravação parcial, excluir a área/processo
 * apagaria esses itens em cascata sem passar pelas travas. (Não exige que a
 * área da ação seja a do processo: há dados antigos desalinhados.)
 */
export function hasBrokenReferences(document: PanoramaData): boolean {
  const areaIds = new Set(document.areas.map((area) => area.id));
  const processIds = new Set(document.processes.map((process) => process.id));
  return (
    document.processes.some((process) => !areaIds.has(process.areaId)) ||
    document.actions.some(
      (action) => !areaIds.has(action.areaId) || !processIds.has(action.processId),
    )
  );
}

/**
 * `true` se o documento tem ids repetidos em áreas, processos ou ações. Etapas
 * ficam de fora: a chave delas é (ação, id) e o schema já exige ids únicos por
 * ação; um par antigo repetido entre ações travaria todo salvamento.
 */
export function hasDuplicateIds(document: PanoramaData): boolean {
  return (
    duplicateIds(document.areas).length > 0 ||
    duplicateIds(document.processes).length > 0 ||
    duplicateIds(document.actions).length > 0
  );
}

function sameList(a: string[], b: string[]) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Datas sozinhas (`updatedAt` do processo, `createdAt` da ação) não contam como
 * mudança: as regras de permissão também as ignoram, então quem só visualiza
 * poderia gravá-las e trocar a versão do documento em loop.
 */
function sameProcessRow(a: Process, b: Process) {
  return (
    a.areaId === b.areaId &&
    a.name === b.name &&
    a.status === b.status &&
    a.icon === b.icon &&
    a.manager === b.manager &&
    a.scope === b.scope
  );
}

function sameActionRow(a: Action, b: Action) {
  return (
    a.processId === b.processId &&
    a.areaId === b.areaId &&
    a.problem === b.problem &&
    a.action === b.action &&
    sameList(a.responsibles, b.responsibles) &&
    a.priority === b.priority &&
    a.status === b.status &&
    a.startDate === b.startDate &&
    a.dueDate === b.dueDate &&
    a.progress === b.progress &&
    a.notes === b.notes
  );
}

function sameSteps(a: Action["steps"], b: Action["steps"]) {
  return (
    a.length === b.length &&
    a.every((step, index) => {
      const other = b[index];
      return (
        step.id === other.id &&
        step.title === other.title &&
        sameList(step.responsibles, other.responsibles) &&
        step.dueDate === other.dueDate &&
        step.done === other.done &&
        step.notes === other.notes
      );
    })
  );
}

function removedIds(before: { id: string }[], after: { id: string }[]) {
  const kept = new Set(after.map((item) => item.id));
  return before.filter((item) => !kept.has(item.id)).map((item) => item.id);
}

export function diffForStorage(current: PanoramaData, next: PanoramaData): StorageDiff {
  const currentAreas = new Map(current.areas.map((area, index) => [area.id, { area, index }]));
  const areas: StorageDiff["areas"] = { created: [], updated: [], removed: removedIds(current.areas, next.areas) };
  next.areas.forEach((area, order) => {
    const saved = currentAreas.get(area.id);
    const row = { id: area.id, name: area.name, color: area.color, order };
    if (!saved) areas.created.push(row);
    else if (saved.area.name !== area.name || saved.area.color !== area.color || saved.index !== order) {
      areas.updated.push(row);
    }
  });

  const currentProcesses = new Map(current.processes.map((process) => [process.id, process]));
  const processes: StorageDiff["processes"] = {
    created: [],
    updated: [],
    dimensionsChanged: [],
    removed: removedIds(current.processes, next.processes),
  };
  for (const process of next.processes) {
    const saved = currentProcesses.get(process.id);
    if (!saved) {
      processes.created.push(process);
      if (process.dimensions.length > 0) processes.dimensionsChanged.push(process);
      continue;
    }
    // A tabela de dimensões não guarda ordem: compara como conjunto.
    const dimensionsChanged = !sameList(
      [...saved.dimensions].sort(),
      [...process.dimensions].sort(),
    );
    if (dimensionsChanged) processes.dimensionsChanged.push(process);
    // Dimensões alteradas também regravam a linha: `updatedAt` alimenta o
    // indicador "processo sem atualização" e o CSV.
    if (dimensionsChanged || !sameProcessRow(saved, process)) processes.updated.push(process);
  }

  const currentActions = new Map(current.actions.map((action) => [action.id, action]));
  const actions: StorageDiff["actions"] = {
    created: [],
    updated: [],
    stepsChanged: [],
    removed: removedIds(current.actions, next.actions),
  };
  for (const action of next.actions) {
    const saved = currentActions.get(action.id);
    if (!saved) {
      actions.created.push(action);
      if (action.steps.length > 0) actions.stepsChanged.push(action);
      continue;
    }
    if (!sameActionRow(saved, action)) actions.updated.push(action);
    if (!sameSteps(saved.steps, action.steps)) actions.stepsChanged.push(action);
  }

  return { areas, processes, actions };
}

/** Nenhuma linha a gravar. */
export function isEmptyDiff(diff: StorageDiff): boolean {
  return (
    diff.areas.created.length + diff.areas.updated.length + diff.areas.removed.length === 0 &&
    diff.processes.created.length +
      diff.processes.updated.length +
      diff.processes.removed.length +
      diff.processes.dimensionsChanged.length ===
      0 &&
    diff.actions.created.length +
      diff.actions.updated.length +
      diff.actions.removed.length +
      diff.actions.stepsChanged.length ===
      0
  );
}
