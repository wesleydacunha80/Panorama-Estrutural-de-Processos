import "server-only";

import { cacheLife, cacheTag, revalidateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { HeadcountData } from "@/lib/panorama/headcount";
import { readResponsibles } from "@/lib/panorama/responsibles";
import type {
  ActionPriority,
  ActionStatus,
  Dimension,
  PanoramaData,
  PanoramaStructure,
  ProcessStatus,
} from "@/lib/panorama/types";

/**
 * Leituras do Panorama com cache compartilhado (`'use cache: remote'`).
 *
 * - Com `REDIS_URL`: o cache fica no Redis e vale para todas as instâncias
 *   (handler em `cache-handlers/redis-cache-handler.js`).
 * - Sem `REDIS_URL`: o Next usa o cache em memória do próprio processo.
 *
 * Os dados são globais (não por usuário), por isso a mesma entrada serve a todos.
 * Toda escrita chama `invalidate*()`, que expira a tag na hora: depois de salvar,
 * ninguém vê a versão antiga.
 */

export const PANORAMA_TAG = "panorama:document";
export const META_TAG = "panorama:meta";

/**
 * Perfil do cache. A invalidação nas escritas é o que mantém os dados certos;
 * o tempo de vida é só uma rede de segurança para escritas feitas fora da
 * aplicação (ex.: `prisma db seed`). Para essas, rode `bun run cache:clear`.
 */
const PANORAMA_CACHE_LIFE = {
  stale: 30, // cliente pode reutilizar por 30 s
  revalidate: 5 * 60, // após 5 min, serve e atualiza em segundo plano
  expire: 60 * 60, // após 1 h, recalcula antes de servir
};

// ---------------------------------------------------------------- documento

/** Lê o documento direto do banco (sem cache). */
export async function readPanoramaDocument(): Promise<PanoramaData> {
  // A versão vem antes dos dados: se alguém salvar no meio, o par fica com versão
  // antiga e a próxima gravação é recusada, em vez de apagar o que foi salvo.
  const meta = await prisma.documentMeta.findUnique({ where: { id: "global" } });
  const [areas, processes, actions] = await Promise.all([
    prisma.area.findMany({ orderBy: [{ order: "asc" }, { id: "asc" }] }),
    prisma.process.findMany({
      orderBy: [{ area: { order: "asc" } }, { id: "asc" }],
      include: { dimensions: true },
    }),
    prisma.action.findMany({
      orderBy: { id: "asc" },
      include: { steps: { orderBy: [{ order: "asc" }, { id: "asc" }] } },
    }),
  ]);

  return {
    areas: areas.map((area) => ({
      id: area.id,
      name: area.name,
      color: area.color,
    })),
    processes: processes.map((process) => ({
      id: process.id,
      areaId: process.areaId,
      name: process.name,
      status: process.status as ProcessStatus,
      dimensions: process.dimensions.map(
        (dimension) => dimension.dimension as Dimension,
      ),
      icon: process.icon,
      manager: process.manager,
      scope: process.scope,
      updatedAt: process.updatedAt.toISOString(),
    })),
    actions: actions.map((action) => ({
      id: action.id,
      processId: action.processId,
      areaId: action.areaId,
      problem: action.problem,
      action: action.action,
      // Normaliza e, se a lista estiver vazia, recupera do texto legado (linha
      // gravada por um servidor antigo durante o deploy ou após um rollback).
      responsibles: readResponsibles(action),
      priority: action.priority as ActionPriority,
      status: action.status as ActionStatus,
      startDate: action.startDate,
      dueDate: action.dueDate,
      progress: action.progress,
      notes: action.notes,
      steps: action.steps.map((step) => ({
        id: step.id,
        title: step.title,
        responsibles: readResponsibles(step),
        dueDate: step.dueDate,
        done: step.done,
        notes: step.notes,
      })),
      createdAt: action.createdAt.toISOString(),
    })),
    updatedAt: meta?.updatedAt.toISOString() ?? new Date(0).toISOString(),
  };
}

/** Documento com cache compartilhado. Use nas leituras (GET). */
export async function getPanoramaDocument(): Promise<PanoramaData> {
  "use cache: remote";
  cacheTag(PANORAMA_TAG);
  cacheLife(PANORAMA_CACHE_LIFE);
  return readPanoramaDocument();
}

/** Só áreas e processos (id, nome, cor, área, ícone), direto do banco. */
export async function readPanoramaStructure(): Promise<PanoramaStructure> {
  const [areas, processes] = await Promise.all([
    prisma.area.findMany({
      orderBy: [{ order: "asc" }, { id: "asc" }],
      select: { id: true, name: true, color: true },
    }),
    prisma.process.findMany({
      orderBy: [{ area: { order: "asc" } }, { id: "asc" }],
      select: { id: true, areaId: true, name: true, icon: true },
    }),
  ]);
  return { areas, processes };
}

/**
 * Estrutura com cache compartilhado. Usa a mesma tag do documento: toda escrita
 * que chama `invalidatePanoramaDocument()` expira as duas juntas.
 */
export async function getPanoramaStructure(): Promise<PanoramaStructure> {
  "use cache: remote";
  cacheTag(PANORAMA_TAG);
  cacheLife(PANORAMA_CACHE_LIFE);
  return readPanoramaStructure();
}

/** Expira o documento em cache imediatamente (chame após cada escrita). */
export function invalidatePanoramaDocument() {
  revalidateTag(PANORAMA_TAG, { expire: 0 });
}

// ---------------------------------------------------------------- catálogo

export type PanoramaMetaPayload = {
  statuses: {
    id: string;
    label: string;
    shortLabel: string;
    description: string;
    hex: string;
    icon: string;
    order: number;
  }[];
  dimensions: {
    id: string;
    label: string;
    shortLabel: string;
    description: string;
    icon: string;
    order: number;
  }[];
};

/** Lê o catálogo (status e dimensões) direto do banco. */
export async function readPanoramaMeta(): Promise<PanoramaMetaPayload> {
  const [statuses, dimensions] = await Promise.all([
    prisma.operationalStatus.findMany({ orderBy: [{ order: "asc" }, { id: "asc" }] }),
    prisma.supportDimension.findMany({ orderBy: [{ order: "asc" }, { id: "asc" }] }),
  ]);
  return {
    statuses: statuses.map((status) => ({
      id: status.id,
      label: status.label,
      shortLabel: status.shortLabel,
      description: status.description,
      hex: status.hex,
      icon: status.icon,
      order: status.order,
    })),
    dimensions: dimensions.map((dimension) => ({
      id: dimension.id,
      label: dimension.label,
      shortLabel: dimension.shortLabel,
      description: dimension.description,
      icon: dimension.icon,
      order: dimension.order,
    })),
  };
}

/** Catálogo com cache compartilhado. Muda raramente. */
export async function getPanoramaMeta(): Promise<PanoramaMetaPayload> {
  "use cache: remote";
  cacheTag(META_TAG);
  cacheLife(PANORAMA_CACHE_LIFE);
  return readPanoramaMeta();
}

export function invalidatePanoramaMeta() {
  revalidateTag(META_TAG, { expire: 0 });
}

// --------------------------------------------------------------- pessoas

export const HEADCOUNT_TAG = "panorama:headcount";

/** Escalas, objetivos e pessoas por escala, direto do banco. */
export async function readHeadcount(): Promise<HeadcountData> {
  const [shifts, targets, counts] = await Promise.all([
    prisma.workShift.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, description: true },
    }),
    prisma.processHeadcountTarget.findMany(),
    prisma.processHeadcount.findMany(),
  ]);
  return { shifts, targets, counts };
}

/** Pessoas com cache compartilhado. */
export async function getHeadcount(): Promise<HeadcountData> {
  "use cache: remote";
  cacheTag(HEADCOUNT_TAG);
  cacheLife(PANORAMA_CACHE_LIFE);
  return readHeadcount();
}

export function invalidateHeadcount() {
  revalidateTag(HEADCOUNT_TAG, { expire: 0 });
}
