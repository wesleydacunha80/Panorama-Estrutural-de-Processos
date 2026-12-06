import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { formatResponsibles } from "@/lib/panorama/responsibles";
import type { StorageDiff } from "@/lib/panorama/storage-diff";
import type { Action, Process } from "@/lib/panorama/types";

function processRow(process: Process) {
  return {
    areaId: process.areaId,
    name: process.name,
    status: process.status,
    icon: process.icon,
    manager: process.manager,
    scope: process.scope,
    updatedAt: new Date(process.updatedAt),
  };
}

function actionRow(action: Action) {
  return {
    processId: action.processId,
    areaId: action.areaId,
    problem: action.problem,
    action: action.action,
    responsibles: action.responsibles,
    // Legado (clientes antigos e rollback): a lista unida em texto.
    responsible: formatResponsibles(action.responsibles),
    priority: action.priority,
    status: action.status,
    startDate: action.startDate,
    dueDate: action.dueDate,
    progress: action.progress,
    notes: action.notes,
    createdAt: new Date(action.createdAt),
  };
}

function stepRows(action: Action) {
  return action.steps.map((step, index) => ({
    id: step.id,
    actionId: action.id,
    title: step.title,
    responsibles: step.responsibles,
    responsible: formatResponsibles(step.responsibles),
    dueDate: step.dueDate,
    done: step.done,
    notes: step.notes,
    order: index,
  }));
}

/**
 * Grava só as linhas que mudaram (dentro da transação de quem chama). Ordem:
 * cria (pais antes dos filhos), atualiza e só então remove — assim um item
 * movido para outro pai já saiu do antigo quando ele é excluído em cascata.
 * Quem chama garante que nada restante aponta para o que é removido.
 */
export async function writeStorageDiff(
  tx: Prisma.TransactionClient,
  diff: StorageDiff,
): Promise<void> {
  const { areas, processes, actions } = diff;

  // Áreas.
  if (areas.created.length) await tx.area.createMany({ data: areas.created });
  for (const { id, ...data } of areas.updated) {
    await tx.area.update({ where: { id }, data });
  }

  // Processos e dimensões.
  if (processes.created.length) {
    await tx.process.createMany({
      data: processes.created.map((process) => ({ id: process.id, ...processRow(process) })),
    });
  }
  for (const process of processes.updated) {
    await tx.process.update({ where: { id: process.id }, data: processRow(process) });
  }
  if (processes.dimensionsChanged.length) {
    await tx.processDimension.deleteMany({
      where: { processId: { in: processes.dimensionsChanged.map((process) => process.id) } },
    });
    const rows = processes.dimensionsChanged.flatMap((process) =>
      [...new Set(process.dimensions)].map((dimension) => ({ processId: process.id, dimension })),
    );
    if (rows.length) await tx.processDimension.createMany({ data: rows });
  }

  // Ações e etapas.
  if (actions.created.length) {
    await tx.action.createMany({
      data: actions.created.map((action) => ({ id: action.id, ...actionRow(action) })),
    });
  }
  for (const action of actions.updated) {
    // `createdAt` de ação existente não muda (o valor do cliente é ignorado).
    const { createdAt: _createdAt, ...data } = actionRow(action);
    void _createdAt;
    await tx.action.update({ where: { id: action.id }, data });
  }
  if (actions.stepsChanged.length) {
    await tx.actionStep.deleteMany({
      where: { actionId: { in: actions.stepsChanged.map((action) => action.id) } },
    });
    const stepsData = actions.stepsChanged.flatMap(stepRows);
    if (stepsData.length) await tx.actionStep.createMany({ data: stepsData });
  }

  // Remoções por último (etapas, dimensões e ações saem em cascata com os pais).
  if (actions.removed.length) {
    await tx.action.deleteMany({ where: { id: { in: actions.removed } } });
  }
  if (processes.removed.length) {
    await tx.process.deleteMany({ where: { id: { in: processes.removed } } });
  }
  if (areas.removed.length) {
    await tx.area.deleteMany({ where: { id: { in: areas.removed } } });
  }
}
