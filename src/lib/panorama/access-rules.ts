import type { PanoramaPermissions } from "@/lib/permissions";
import { stepsError } from "@/lib/panorama/steps";
import type { Action, ActionStep, PanoramaData, Process } from "@/lib/panorama/types";

/**
 * Regras puras de acesso ao documento do Panorama (sem I/O), usadas pela rota
 * `/api/panorama`. Separadas de `server/access.ts` para poderem ser testadas.
 */

export type PanoramaAccess = PanoramaPermissions & {
  userId: string;
  /** Nome do usuário (autor no histórico de alterações). */
  userName?: string;
  areaIds: Set<string>;
  /** Processos selecionados no cadastro do usuário. Área sem processo selecionado = todos os da área. */
  processIds: Set<string>;
  /** Áreas liberadas como "só visualizar". */
  viewOnlyAreaIds: Set<string>;
  /** Processos liberados como "só visualizar". */
  viewOnlyProcessIds: Set<string>;
};

/** O que o usuário pode editar; `null` = sem restrição (perfis com escopo total). */
export type EditableScope = {
  areaIds: string[] | null;
  processIds: string[] | null;
};

type HasProcesses = { processes: Pick<Process, "id" | "areaId">[] };

/** Áreas em que o usuário está limitado a processos específicos. */
export function restrictedAreaIds(document: HasProcesses, access: PanoramaAccess) {
  return new Set(
    document.processes
      .filter((process) => access.processIds.has(process.id))
      .map((process) => process.areaId),
  );
}

/**
 * Áreas onde o usuário pode criar processos e processos que ele pode editar.
 * Área limitada a processos: vale o nível de cada processo; senão, o da área.
 * As permissões do perfil (RBAC) continuam valendo por cima disso.
 */
export function editableScope(
  document: PanoramaData,
  access: PanoramaAccess,
): { areaIds: Set<string>; processIds: Set<string> } | null {
  if (access.scope === "all") return null;
  const restricted = restrictedAreaIds(document, access);
  const areaIds = new Set(
    [...access.areaIds].filter((id) => !access.viewOnlyAreaIds.has(id)),
  );
  const processIds = new Set(
    document.processes
      .filter((process) => {
        if (!access.areaIds.has(process.areaId)) return false;
        if (restricted.has(process.areaId)) {
          return (
            access.processIds.has(process.id) &&
            !access.viewOnlyProcessIds.has(process.id)
          );
        }
        return !access.viewOnlyAreaIds.has(process.areaId);
      })
      .map((process) => process.id),
  );
  return { areaIds, processIds };
}

/** Versão serializável de `editableScope` para o cliente. */
export function editableScopeJson(
  document: PanoramaData,
  access: PanoramaAccess,
): EditableScope {
  const scope = editableScope(document, access);
  return {
    areaIds: scope ? [...scope.areaIds] : null,
    processIds: scope ? [...scope.processIds] : null,
  };
}

// ------------------------------------------------------------------- leitura

/**
 * Recorta áreas e processos para o que o usuário pode ver. Base de
 * `scopeDocument` e da rota `/api/panorama/structure`: as duas seguem a mesma regra.
 */
export function scopeStructure<
  T extends { areas: { id: string }[]; processes: Pick<Process, "id" | "areaId">[] },
>(document: T, access: PanoramaAccess): T {
  if (access.scope === "all") return document;

  const restricted = restrictedAreaIds(document, access);
  return {
    ...document,
    areas: document.areas.filter((area) => access.areaIds.has(area.id)),
    processes: document.processes.filter(
      (process) =>
        access.areaIds.has(process.areaId) &&
        (!restricted.has(process.areaId) || access.processIds.has(process.id)),
    ),
  };
}

/** Recorta o documento para o que o usuário pode ver. */
export function scopeDocument(
  document: PanoramaData,
  access: PanoramaAccess,
): PanoramaData {
  if (access.scope === "all") return document;

  const scoped = scopeStructure(document, access);
  const visibleProcessIds = new Set(scoped.processes.map((process) => process.id));
  return {
    ...scoped,
    actions: document.actions.filter((action) =>
      visibleProcessIds.has(action.processId),
    ),
  };
}

// ------------------------------------------------------------------- escrita

function byId<T extends { id: string }>(items: T[]) {
  return new Map(items.map((item) => [item.id, item]));
}

function sameProcess(a: Process, b: Process) {
  return (
    a.name === b.name &&
    a.areaId === b.areaId &&
    a.status === b.status &&
    a.icon === b.icon &&
    a.manager === b.manager &&
    a.scope === b.scope &&
    a.dimensions.length === b.dimensions.length &&
    a.dimensions.every((dimension) => b.dimensions.includes(dimension))
  );
}

function sameList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function sameSteps(a: ActionStep[], b: ActionStep[]) {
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

function sameAction(a: Action, b: Action) {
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
    a.notes === b.notes &&
    sameSteps(a.steps, b.steps)
  );
}

function sameItems<T extends { id: string }>(a: T[], b: T[], same: (a: T, b: T) => boolean) {
  const others = byId(b);
  return (
    a.length === b.length &&
    a.every((item) => {
      const other = others.get(item.id);
      return other !== undefined && same(item, other);
    })
  );
}

/** Mesmo conteúdo, ignorando datas de atualização: o envio já estava salvo. */
export function sameDocument(a: PanoramaData, b: PanoramaData) {
  return (
    a.areas.length === b.areas.length &&
    a.areas.every((area, index) => {
      const other = b.areas[index];
      return area.id === other.id && area.name === other.name && area.color === other.color;
    }) &&
    sameItems(a.processes, b.processes, sameProcess) &&
    sameItems(a.actions, b.actions, sameAction)
  );
}

/** Documento recebido do cliente: `steps` e as `notes` delas podem faltar em versões antigas. */
export type IncomingPanoramaData = Omit<PanoramaData, "actions"> & {
  actions: (Omit<Action, "steps"> & {
    steps?: (Omit<ActionStep, "notes"> & { notes?: string })[];
  })[];
};

/** Completa o que veio sem `steps` ou sem `notes` com o que está salvo, para não apagá-lo. */
export function withSavedSteps(
  before: PanoramaData,
  incoming: IncomingPanoramaData,
): PanoramaData {
  const saved = byId(before.actions);
  return {
    ...incoming,
    actions: incoming.actions.map((action) => {
      const savedSteps = saved.get(action.id)?.steps ?? [];
      const savedById = byId(savedSteps);
      return {
        ...action,
        steps:
          action.steps?.map((step) => ({
            ...step,
            notes: step.notes ?? savedById.get(step.id)?.notes ?? "",
          })) ?? savedSteps,
      };
    }),
  };
}

/**
 * Compara o que o usuário enxergava (`before`, já recortado pelo escopo) com o
 * que ele enviou (`after`) e devolve o primeiro motivo de recusa, ou `null`.
 */
export function validateChanges(
  before: PanoramaData,
  after: PanoramaData,
  access: PanoramaAccess,
): string | null {
  const scoped = access.scope !== "all";

  // ---- áreas
  const beforeAreas = byId(before.areas);
  const afterAreas = byId(after.areas);
  for (const area of after.areas) {
    const previous = beforeAreas.get(area.id);
    if (!previous) {
      if (!access.area.create) return "Seu perfil não pode criar áreas.";
    } else if (previous.name !== area.name || previous.color !== area.color) {
      if (!access.area.update) return "Seu perfil não pode editar áreas.";
    }
  }
  for (const area of before.areas) {
    if (!afterAreas.has(area.id) && !access.area.delete) {
      return "Seu perfil não pode excluir áreas.";
    }
  }
  const reordered =
    before.areas.length === after.areas.length &&
    before.areas.some((area, index) => after.areas[index]?.id !== area.id);
  if (reordered && !access.area.update) {
    return "Seu perfil não pode reordenar áreas.";
  }

  // Escopo restrito: só cria/move processos em áreas com nível "editar" e só
  // altera processos (e ações deles) com nível "editar".
  const editable = scoped ? editableScope(before, access) : null;
  const allowedAreaIds = editable?.areaIds ?? null;
  const newProcessIds = new Set(
    after.processes
      .filter((process) => !before.processes.some((item) => item.id === process.id))
      .map((process) => process.id),
  );
  const canEditProcess = (id: string) =>
    !editable || newProcessIds.has(id) || editable.processIds.has(id);
  const VIEW_ONLY = "Você tem acesso somente para visualizar este processo.";

  // ---- processos
  const beforeProcesses = byId(before.processes);
  const afterProcesses = byId(after.processes);
  for (const process of after.processes) {
    const previous = beforeProcesses.get(process.id);
    if (!previous) {
      if (!access.process.create) return "Seu perfil não pode criar processos.";
      if (allowedAreaIds && !allowedAreaIds.has(process.areaId)) {
        return "Você só pode criar processos nas áreas liberadas para você.";
      }
      continue;
    }
    if (sameProcess(previous, process)) continue;
    if (!access.process.update) return "Seu perfil não pode editar processos.";
    if (!canEditProcess(process.id)) return VIEW_ONLY;
    if (previous.areaId !== process.areaId) {
      if (!access.process.changeArea) {
        return "Seu perfil não pode mover processos de área.";
      }
      if (allowedAreaIds && !allowedAreaIds.has(process.areaId)) {
        return "Você só pode mover processos para áreas liberadas para você.";
      }
    }
  }
  for (const process of before.processes) {
    if (afterProcesses.has(process.id)) continue;
    if (!access.process.delete) return "Seu perfil não pode excluir processos.";
    if (!canEditProcess(process.id)) return VIEW_ONLY;
  }

  // ---- ações
  const beforeActions = byId(before.actions);
  const afterActions = byId(after.actions);
  for (const action of after.actions) {
    if (!afterProcesses.has(action.processId)) {
      return "A ação precisa estar vinculada a um processo visível para você.";
    }
    const previous = beforeActions.get(action.id);
    if (!previous) {
      if (!access.action.create) return "Seu perfil não pode criar ações.";
      if (!canEditProcess(action.processId)) return VIEW_ONLY;
      const invalid = stepsError(action);
      if (invalid) return invalid;
      continue;
    }
    if (sameAction(previous, action)) continue;
    if (!canEditProcess(previous.processId) || !canEditProcess(action.processId)) {
      return VIEW_ONLY;
    }
    // Mudar a área da ação junto com o processo é consequência de editar o processo.
    const followsProcess =
      previous.areaId !== action.areaId &&
      afterProcesses.get(action.processId)?.areaId === action.areaId &&
      sameAction({ ...previous, areaId: action.areaId }, action);
    if (!followsProcess && !access.action.update) {
      return "Seu perfil não pode editar ações.";
    }
    if (previous.dueDate !== action.dueDate && !access.action.updateDueDate) {
      return `Seu perfil não pode alterar o prazo da ação ${action.id}.`;
    }
    // Excluir etapa exige a mesma permissão: senão bastaria excluir e recriar
    // para trocar o prazo.
    if (!access.action.updateDueDate) {
      const nextSteps = byId(action.steps);
      for (const step of previous.steps) {
        const next = nextSteps.get(step.id);
        if (!next) return `Seu perfil não pode excluir etapas da ação ${action.id}.`;
        if (next.dueDate !== step.dueDate) {
          return `Seu perfil não pode alterar o prazo das etapas da ação ${action.id}.`;
        }
      }
    }
    const invalid = followsProcess ? null : stepsError(action);
    if (invalid) return invalid;
  }
  for (const action of before.actions) {
    if (afterActions.has(action.id)) continue;
    if (!canEditProcess(action.processId)) return VIEW_ONLY;
    const processRemoved = !afterProcesses.has(action.processId);
    if (!access.action.delete && !(processRemoved && access.process.delete)) {
      return "Seu perfil não pode excluir ações.";
    }
  }

  return null;
}

/** Próximo ID livre no padrão A-001 considerando todo o documento. */
function nextFreeActionId(taken: Set<string>) {
  let max = 0;
  for (const id of taken) {
    const match = /^A-(\d+)$/.exec(id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `A-${String(max + 1).padStart(3, "0")}`;
}

/**
 * Para perfis com escopo restrito, o cliente só envia a parte que enxerga.
 * Junta essa parte ao restante do documento atual, preservando o que está
 * fora do escopo do usuário.
 */
export function mergeScopedDocument(
  current: PanoramaData,
  before: PanoramaData,
  after: PanoramaData,
): PanoramaData {
  const beforeProcessIds = new Set(before.processes.map((item) => item.id));
  const afterProcesses = byId(after.processes);
  const processes: Process[] = [];
  for (const process of current.processes) {
    if (!beforeProcessIds.has(process.id)) processes.push(process);
    else {
      const updated = afterProcesses.get(process.id);
      if (updated) processes.push(updated);
      afterProcesses.delete(process.id);
    }
  }
  processes.push(...afterProcesses.values());

  const beforeActionIds = new Set(before.actions.map((item) => item.id));
  const afterActions = byId(after.actions);
  const actions: Action[] = [];
  for (const action of current.actions) {
    if (!beforeActionIds.has(action.id)) actions.push(action);
    else {
      const updated = afterActions.get(action.id);
      if (updated) actions.push(updated);
      afterActions.delete(action.id);
    }
  }
  // O cliente gera IDs de ação a partir do que enxerga; se colidir com uma ação
  // fora do escopo dele, recebe um novo ID livre.
  const taken = new Set(actions.map((action) => action.id));
  for (const action of afterActions.values()) {
    const id = taken.has(action.id) ? nextFreeActionId(taken) : action.id;
    taken.add(id);
    actions.push({ ...action, id });
  }

  // Perfis restritos não alteram áreas (validado antes): mantém as atuais.
  return { ...after, areas: current.areas, processes, actions };
}
