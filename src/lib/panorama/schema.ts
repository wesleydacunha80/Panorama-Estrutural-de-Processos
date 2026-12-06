import { z } from "zod";
import { ACTION_PRIORITIES, ACTION_STATUSES } from "./types";
import {
  MAX_LEGACY_RESPONSIBLE_LENGTH,
  MAX_RESPONSIBLE_LENGTH,
  MAX_RESPONSIBLES,
  legacyResponsibles,
  normalizeResponsibles,
} from "./responsibles";

/**
 * Validação compartilhada (cliente/servidor) do documento enviado à API.
 * No backend, os dados são gravados em tabelas relacionais (áreas, processos,
 * dimensões e ações), sem seed e sem vínculo com usuário.
 */

const areaSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  color: z.string().min(1),
});

const processSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  areaId: z.string().min(1),
  // IDs livres: status e dimensões são definidos no catálogo administrativo.
  status: z.string().min(1),
  dimensions: z.array(z.string().min(1)),
  icon: z.string(),
  manager: z.string(),
  scope: z.string(),
  updatedAt: z.string().min(1),
});

/**
 * Responsáveis: lista nova (`responsibles`) ou, em clientes antigos (aba aberta,
 * app desktop desatualizado), o texto único `responsible`. Sai sempre como lista.
 */
const responsiblesFields = {
  responsibles: z
    .array(z.string().max(MAX_RESPONSIBLE_LENGTH))
    .max(MAX_RESPONSIBLES)
    .optional(),
  // Ignorado quando `responsibles` vem junto (clientes novos podem reenviar o
  // texto legado que receberam do GET).
  responsible: z.string().max(MAX_LEGACY_RESPONSIBLE_LENGTH).optional(),
};

function withResponsibles<T extends { responsibles?: string[]; responsible?: string }>({
  responsible,
  responsibles,
  ...rest
}: T) {
  return {
    ...rest,
    // A lista normalizada sempre respeita os limites (quantidade e tamanho),
    // inclusive vinda do texto antigo: nada gravado aqui é recusado depois.
    responsibles:
      responsibles !== undefined
        ? normalizeResponsibles(responsibles)
        : legacyResponsibles(responsible),
  } as Omit<T, "responsible" | "responsibles"> & { responsibles: string[] };
}

const actionStepSchema = z
  .object({
    id: z.string().min(1).max(200),
    title: z.string().trim().min(1).max(500),
    ...responsiblesFields,
    dueDate: z.iso.date(),
    done: z.boolean(),
    // Ausente em clientes antigos: o servidor mantém a observação salva.
    notes: z.string().max(2000).optional(),
  })
  .transform(withResponsibles);

const actionSchema = z.object({
  id: z.string().min(1),
  processId: z.string().min(1),
  areaId: z.string().min(1),
  problem: z.string(),
  action: z.string(),
  ...responsiblesFields,
  priority: z.enum(ACTION_PRIORITIES),
  status: z.enum(ACTION_STATUSES),
  startDate: z.string(),
  dueDate: z.string(),
  progress: z.number().int().min(0).max(100),
  notes: z.string(),
  // Ausente em clientes antigos (aba aberta, app desktop): o servidor mantém as
  // etapas salvas (`withSavedSteps`).
  steps: z
    .array(actionStepSchema)
    .max(100)
    .refine((steps) => new Set(steps.map((step) => step.id)).size === steps.length, {
      message: "IDs de etapa repetidos.",
    })
    .optional(),
  createdAt: z.string().min(1),
}).transform(withResponsibles);

export const panoramaDataSchema = z.object({
  areas: z.array(areaSchema),
  processes: z.array(processSchema),
  actions: z.array(actionSchema),
  updatedAt: z.string().min(1),
  /** Versão do servidor em que a alteração se baseou. Ausente em clientes antigos. */
  baseUpdatedAt: z.string().min(1).optional(),
});

const MAX_PATCH_ITEMS = 10_000;
const idList = z.array(z.string().min(1).max(200)).max(MAX_PATCH_ITEMS);

/** PATCH: só o que mudou (ver `src/lib/panorama/patch.ts`). Versão de base obrigatória. */
export const panoramaPatchSchema = z.object({
  baseUpdatedAt: z.string().min(1),
  areas: z
    .object({
      upsert: z.array(areaSchema).max(MAX_PATCH_ITEMS).optional(),
      remove: idList.optional(),
      order: idList.optional(),
    })
    .optional(),
  processes: z
    .object({
      upsert: z.array(processSchema).max(MAX_PATCH_ITEMS).optional(),
      remove: idList.optional(),
    })
    .optional(),
  actions: z
    .object({
      upsert: z.array(actionSchema).max(MAX_PATCH_ITEMS).optional(),
      remove: idList.optional(),
    })
    .optional(),
});

const operationalStatusSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  shortLabel: z.string().min(1),
  description: z.string(),
  hex: z.string().min(1),
  icon: z.string().min(1),
  order: z.number().int(),
});

const supportDimensionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  shortLabel: z.string().min(1),
  description: z.string(),
  icon: z.string().min(1),
  order: z.number().int(),
});

/** Catálogo editável de status operacionais e dimensões de suporte. */
export const panoramaMetaSchema = z.object({
  statuses: z.array(operationalStatusSchema),
  dimensions: z.array(supportDimensionSchema),
  /** Troca de ID (antigo → novo): migra os processos que usam o ID antigo. */
  renames: z
    .object({
      statuses: z.record(z.string().min(1), z.string().min(1)).optional(),
      dimensions: z.record(z.string().min(1), z.string().min(1)).optional(),
    })
    .optional(),
});
