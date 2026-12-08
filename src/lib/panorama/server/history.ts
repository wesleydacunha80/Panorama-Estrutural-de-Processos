import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_HISTORY_DAYS,
  diffDocuments,
  type HistoryEntity,
  type HistoryEntry,
} from "@/lib/panorama/history";
import { readResponsibles } from "@/lib/panorama/responsibles";
import type { PanoramaData } from "@/lib/panorama/types";

/** Dias de retenção: `CHANGE_HISTORY_DAYS` ou 30. */
export function historyDays(): number {
  const value = Number(process.env.CHANGE_HISTORY_DAYS);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_HISTORY_DAYS;
}

function cutoff(): Date {
  return new Date(Date.now() - historyDays() * 24 * 60 * 60 * 1000);
}

/** Limpeza da retenção no máximo uma vez por hora (por instância), não a cada gravação. */
const PURGE_INTERVAL_MS = 60 * 60 * 1000;
let lastPurgeAt = 0;

/**
 * Registra o que mudou numa gravação e apaga o que passou da retenção (no
 * máximo uma vez por hora). Melhor esforço: roda depois da resposta (`after` na
 * rota) e nunca desfaz a gravação. Se falhar (ex.: a
 * tabela ainda não foi criada pela migração), só fica no log do servidor.
 */
export async function recordDocumentChanges(
  before: PanoramaData,
  after: PanoramaData,
  author: { userId: string; userName: string },
  at: Date,
): Promise<void> {
  try {
    const changes = diffDocuments(before, after);
    if (changes.length > 0) {
      await prisma.changeLog.createMany({
        data: changes.map((change) => ({
          at,
          userId: author.userId,
          userName: author.userName,
          entity: change.entity,
          entityId: change.entityId,
          kind: change.kind,
          areaId: change.areaId,
          processId: change.processId,
          before: (change.before ?? undefined) as Prisma.InputJsonValue | undefined,
          after: (change.after ?? undefined) as Prisma.InputJsonValue | undefined,
        })),
      });
    }
    const now = Date.now();
    if (now - lastPurgeAt >= PURGE_INTERVAL_MS) {
      lastPurgeAt = now;
      await prisma.changeLog.deleteMany({ where: { at: { lt: cutoff() } } });
    }
  } catch (error) {
    console.error("Histórico de alterações não registrado:", error);
  }
}

type Row = {
  id: string;
  at: Date;
  userName: string;
  entity: string;
  entityId: string;
  kind: string;
  before: unknown;
  after: unknown;
};

/**
 * Versões de ação gravadas antes de "vários responsáveis" têm `responsible`
 * (texto): viram `responsibles` (lista), na ação e nas etapas, para comparar e
 * restaurar como as versões novas.
 */
function normalizeSnapshot(entity: string, value: unknown): unknown {
  if (entity !== "action" || !value || typeof value !== "object") return value ?? null;
  const { responsible: _legacy, ...action } = value as Record<string, unknown>;
  void _legacy;
  const steps = Array.isArray(action.steps)
    ? action.steps.map((step: unknown) => {
        if (!step || typeof step !== "object") return step;
        const { responsible: _stepLegacy, ...rest } = step as Record<string, unknown>;
        void _stepLegacy;
        return { ...rest, responsibles: readResponsibles(step) };
      })
    : action.steps;
  return { ...action, responsibles: readResponsibles(value), steps };
}

function toEntry(row: Row): HistoryEntry {
  return {
    id: row.id,
    at: row.at.toISOString(),
    userName: row.userName,
    entity: row.entity as HistoryEntity,
    entityId: row.entityId,
    kind: row.kind as HistoryEntry["kind"],
    before: normalizeSnapshot(row.entity, row.before) as HistoryEntry["before"],
    after: normalizeSnapshot(row.entity, row.after) as HistoryEntry["after"],
  };
}

/** Alterações de um item dentro da retenção, da mais recente para a mais antiga. */
export async function readEntityHistory(
  entity: HistoryEntity,
  entityId: string,
  processIds: Set<string> | null,
): Promise<HistoryEntry[]> {
  const rows = await prisma.changeLog.findMany({
    where: {
      entity,
      entityId,
      at: { gte: cutoff() },
      ...(processIds ? { processId: { in: [...processIds] } } : {}),
    },
    orderBy: { at: "desc" },
    take: 100,
  });
  return rows.map(toEntry);
}

/**
 * Itens excluídos dentro da retenção que não voltaram a existir: a última
 * exclusão de cada um, da mais recente para a mais antiga.
 */
export async function readDeleted(
  entity: HistoryEntity,
  existingIds: Set<string>,
  processIds: Set<string> | null,
): Promise<HistoryEntry[]> {
  const rows = await prisma.changeLog.findMany({
    where: {
      entity,
      kind: "delete",
      at: { gte: cutoff() },
      entityId: { notIn: [...existingIds] },
      ...(processIds ? { processId: { in: [...processIds] } } : {}),
    },
    orderBy: { at: "desc" },
    take: 200,
  });
  const seen = new Set<string>();
  return rows
    .filter((row) => (seen.has(row.entityId) ? false : (seen.add(row.entityId), true)))
    .slice(0, 50)
    .map(toEntry);
}
