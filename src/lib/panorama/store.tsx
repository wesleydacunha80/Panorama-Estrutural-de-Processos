"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRealtime } from "@/hooks/use-realtime";
import { useToast } from "@/components/ui/toast";
import {
  panoramaPermissions,
  type PanoramaPermissions,
} from "@/lib/permissions";
import { DEFAULT_CATALOG } from "./catalog";
import type {
  Action,
  ActionInput,
  Area,
  AreaInput,
  OperationalStatus,
  PanoramaData,
  PanoramaMeta,
  Process,
  ProcessInput,
  SupportDimension,
} from "./types";
import { dimensionInfo, statusInfo } from "./lookup";
import { formatDate } from "./format";
import { applySteps } from "./steps";
import {
  formatResponsibles,
  normalizeResponsibles,
  withResponsibleLists,
} from "./responsibles";
import { effectiveActionStatus, storedActionStatus } from "./action-status";
import { ApiError, apiFetch, apiSave } from "@/lib/api";
import { buildPanoramaPatch, isEmptyPatch, type PanoramaPatch } from "./patch";

const QUERY_KEY = ["panorama-data"] as const;
const META_QUERY_KEY = ["panorama-meta"] as const;
/** Dados da aba Pessoas (`useHeadcount`). */
export const HEADCOUNT_QUERY_KEY = ["panorama-headcount"] as const;

/** Estado inicial vazio: não existe mais seed nem importação de localStorage. */
const EMPTY_DATA: PanoramaData = {
  areas: [],
  processes: [],
  actions: [],
  updatedAt: new Date(0).toISOString(),
};

/**
 * Rede de segurança se o tempo real (SSE) cair; só com a tela visível. Longo de
 * propósito: cada consulta custa tráfego e tempo de servidor.
 */
export const FALLBACK_REFETCH_MS = 5 * 60_000;

/**
 * Janela para desfazer uma exclusão de ações (`scheduleRemoveActions`): as ações
 * somem da tela na hora e só saem do servidor depois deste tempo.
 */
export const UNDO_DELETE_MS = 8_000;

/** Exclusão de ações aguardando a janela de desfazer. */
export type PendingActionsDelete = {
  /** Ações escondidas por esta exclusão. */
  ids: string[];
  /** Devolve as ações à tela e cancela a exclusão. `false` se ela já foi enviada. */
  undo: () => boolean;
  /** Envia a exclusão agora, sem esperar o fim da janela. */
  commit: () => void;
};

/** O que dá para editar dentro do recorte do usuário (null = tudo). */
type EditableScope = { areaIds: string[] | null; processIds: string[] | null };

type ServerState = {
  data: PanoramaData | null;
  updatedAt: string | null;
  editable?: EditableScope;
  /** Perfil atual lido do banco pelo servidor. */
  role?: string;
};

/**
 * Gravações do documento, uma por vez e na ordem em que foram feitas. Fica fora do
 * componente para valer também se a tela for trocada durante o envio.
 */
const saves = {
  queue: Promise.resolve() as Promise<void>,
  pending: 0,
  /** Total de alterações já feitas nesta página. */
  count: 0,
  /** Versão → versão que a nossa própria gravação criou a partir dela. */
  successors: new Map<string, string>(),
};

/** Versão atual equivalente à que a alteração usou, após as nossas gravações na fila. */
function latestOwnVersion(version: string | undefined) {
  let latest = version;
  while (latest !== undefined && saves.successors.has(latest)) {
    latest = saves.successors.get(latest);
  }
  return latest;
}

/**
 * Busca o documento sem atropelar o que ainda está sendo salvo: espera a fila e, se
 * houve alteração durante a busca, busca de novo.
 */
async function fetchSettledPanorama(): Promise<ServerState> {
  for (;;) {
    while (saves.pending > 0) await saves.queue;
    const count = saves.count;
    const state = await fetchPanorama();
    if (count === saves.count) return state;
  }
}

/**
 * Resultado de uma gravação. Na falha, `error` traz a mensagem amigável; devolver
 * `true` avisa que quem chamou já mostrou o erro (o store não mostra o seu toast).
 */
export type SaveCallback = (ok: boolean, error?: string) => boolean | void;

/** Recusa do servidor ao gravar o documento, com o status HTTP e o corpo da resposta. */
export class SaveError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "SaveError";
  }
}

/** Mensagem de `SaveError` quando a recusa não traz explicação. */
const SAVE_ERROR_FALLBACK = "Não foi possível salvar os dados.";

/** Mensagens do servidor que não ajudam quem está usando a tela. */
const TECHNICAL_SERVER_MESSAGES = new Set(["JSON inválido.", "Dados inválidos."]);

/** Texto do servidor que dá para mostrar como está: frase curta, sem jargão. */
function isReadableServerMessage(message: string) {
  const text = message.trim();
  return (
    text.length > 0 &&
    text.length <= 200 &&
    !TECHNICAL_SERVER_MESSAGES.has(text) &&
    !/[{}<>]|\b(?:error|failed|undefined|null|exception)\b/i.test(text)
  );
}

/** Explica, em linguagem de quem usa a tela, por que uma gravação falhou. */
export function friendlySaveError(error: unknown): string {
  if (error instanceof SaveError) {
    const { status, code, message } = error;
    // 409 sem ser de versão: cadastro repetido, com a explicação do servidor.
    if (status === 409 && code !== "stale" && message !== SAVE_ERROR_FALLBACK) {
      return message;
    }
    if (status === 409 || code === "stale") {
      return "Outra pessoa alterou estes dados antes. A tela foi atualizada com a versão mais recente.";
    }
    if (status === 401 || status === 403) {
      return "Seu perfil não tem permissão para esta alteração.";
    }
    if ((status === 400 || status === 413 || status === 422) && isReadableServerMessage(message)) {
      return message;
    }
    return "Não foi possível salvar. Tente de novo em instantes.";
  }
  // `fetch` rejeitado (sem rede, servidor inacessível): TypeError no navegador.
  if (error instanceof TypeError) {
    return "Sem conexão com o servidor. Verifique a internet e tente de novo.";
  }
  return "Não foi possível salvar. Tente de novo em instantes.";
}

/**
 * Estado vindo do servidor com responsáveis sempre em lista: tira o texto
 * legado `responsible` (não é reenviado) e aceita servidor antigo, sem lista.
 */
function normalizeServerState<T extends ServerState>(state: T): T {
  return state.data ? { ...state, data: withResponsibleLists(state.data) } : state;
}

async function fetchPanorama(): Promise<ServerState> {
  const response = await apiFetch("/api/panorama", { cache: "no-store" });
  if (!response.ok) {
    throw new ApiError("Não foi possível carregar os dados do servidor.", response.status);
  }
  return normalizeServerState((await response.json()) as ServerState);
}

async function fetchPanoramaMeta(): Promise<PanoramaMeta> {
  const response = await apiFetch("/api/panorama/meta", { cache: "no-store" });
  if (!response.ok) {
    throw new ApiError("Não foi possível carregar o catálogo do servidor.", response.status);
  }
  return (await response.json()) as PanoramaMeta;
}

function nowIso() {
  return new Date().toISOString();
}

export function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

/**
 * Limpa os textos e, com etapas, recalcula % e status. "Atrasada" nunca é
 * gravada: vem do prazo (ver `action-status.ts`).
 */
function cleanActionInput(input: ActionInput): ActionInput {
  return applySteps({
    ...input,
    status: storedActionStatus(input.status),
    problem: input.problem.trim(),
    action: input.action.trim(),
    responsibles: normalizeResponsibles(input.responsibles),
    notes: input.notes.trim(),
    steps: input.steps.map((step) => ({
      ...step,
      title: step.title.trim(),
      responsibles: normalizeResponsibles(step.responsibles),
      notes: step.notes.trim(),
    })),
  });
}

function nextActionId(actions: Action[]) {
  const max = actions.reduce((current, action) => {
    const match = /^A-(\d+)$/.exec(action.id);
    if (!match) return current;
    return Math.max(current, Number(match[1]));
  }, 0);

  return `A-${String(max + 1).padStart(3, "0")}`;
}

function escapeCsv(value: string | number) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = `\uFEFF${rows
    .map((row) => row.map(escapeCsv).join(";"))
    .join("\r\n")}`;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function stamp() {
  return new Date().toISOString().slice(0, 10);
}

type PanoramaContextValue = {
  areas: Area[];
  processes: Process[];
  actions: Action[];
  statuses: OperationalStatus[];
  dimensionsCatalog: SupportDimension[];
  updatedAt: string;
  hydrated: boolean;
  /** O que o perfil logado pode fazer (RBAC do Better Auth). O servidor revalida. */
  permissions: PanoramaPermissions;
  /** Processo liberado no cadastro do usuário com nível "Editar" (sempre true para escopo total). */
  canEditProcess: (processId: string) => boolean;
  /** Área onde o usuário pode criar processos (nível "Editar"). */
  canEditArea: (areaId: string) => boolean;
  addArea: (input: AreaInput) => Area;
  updateArea: (id: string, input: AreaInput) => void;
  removeArea: (id: string) => { ok: boolean; reason?: string };
  moveArea: (id: string, direction: -1 | 1) => void;
  reorderAreas: (fromIndex: number, toIndex: number) => void;
  addProcess: (input: ProcessInput) => Process;
  updateProcess: (id: string, input: ProcessInput) => void;
  removeProcess: (id: string) => void;
  setProcessStatus: (id: string, status: string) => void;
  toggleDimension: (id: string, dimension: string) => void;
  /** `onSaved` recebe o resultado do envio ao servidor (a tela já mudou antes). */
  addAction: (input: ActionInput, onSaved?: SaveCallback) => Action;
  updateAction: (id: string, input: ActionInput, onSaved?: SaveCallback) => void;
  /** Várias ações num único salvamento (ex.: colar linhas na grade). */
  updateActions: (
    entries: { id: string; input: ActionInput }[],
    onSaved?: SaveCallback,
  ) => void;
  /**
   * Restaura uma versão do histórico: substitui a ação com o mesmo ID ou, se
   * ela foi excluída, recria com o mesmo ID (e as etapas da versão).
   */
  restoreAction: (snapshot: Action, onSaved?: SaveCallback) => void;
  /** Exclui na hora (tela e servidor), sem desfazer. */
  removeAction: (id: string) => void;
  /** Exclui na hora (tela e servidor), sem desfazer. */
  removeActions: (ids: string[]) => void;
  /**
   * Exclusão com desfazer: esconde as ações (com as etapas) na hora e só grava a
   * exclusão no servidor após `UNDO_DELETE_MS`, a menos que `undo()` seja chamado.
   * Se a tela fechar antes, a exclusão é enviada na saída (melhor esforço: se o
   * envio não completar, as ações continuam salvas, nada se perde).
   */
  scheduleRemoveActions: (ids: string[]) => PendingActionsDelete;
  /** Envia já todas as exclusões que aguardam a janela de desfazer. */
  flushPendingDeletes: () => void;
  saveCatalog: (catalog: PanoramaMeta) => Promise<boolean>;
  exportProcessesCsv: () => void;
  exportActionsCsv: (items?: Action[]) => void;
  exportAreasCsv: () => void;
};

const PanoramaContext = createContext<PanoramaContextValue | null>(null);

export function PanoramaProvider({
  children,
  role,
}: {
  children: ReactNode;
  role?: string | null;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: serverState, isSuccess } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchSettledPanorama,
    staleTime: 0,
    // Telas escondidas (<Activity>, cacheComponents) desinscrevem a consulta; sem
    // isso o cache era descartado em 5 min e a tela voltava sem dados.
    gcTime: Infinity,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: FALLBACK_REFETCH_MS,
  });
  const { data: metaState } = useQuery({
    queryKey: META_QUERY_KEY,
    queryFn: fetchPanoramaMeta,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: FALLBACK_REFETCH_MS,
  });

  // Tempo real: quando outra pessoa salva Panorama/catálogo, invalida e busca novo estado.
  useRealtime((event) => {
    if (event.topic === "panorama") {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    }
    if (event.topic === "panorama-meta") {
      void queryClient.invalidateQueries({ queryKey: META_QUERY_KEY });
    }
    if (event.topic === "headcount") {
      void queryClient.invalidateQueries({ queryKey: HEADCOUNT_QUERY_KEY });
    }
  }, () => {
    // Reconectou: busca o que mudou enquanto o tempo real esteve fora.
    for (const queryKey of [QUERY_KEY, META_QUERY_KEY, HEADCOUNT_QUERY_KEY]) {
      void queryClient.invalidateQueries({ queryKey });
    }
  });

  const data = serverState?.data ?? EMPTY_DATA;
  // Perfil vindo do servidor (banco, atualizado a cada busca): se o admin muda o
  // perfil com a tela aberta, as permissões da tela acompanham em segundos.
  // O `role` da sessão só vale até a primeira resposta chegar.
  const effectiveRole = serverState?.role ?? role;
  const permissions = useMemo(
    () => panoramaPermissions(effectiveRole),
    [effectiveRole],
  );
  const editable = serverState?.editable;
  const editableSets = useMemo(
    () => ({
      areas: editable?.areaIds ? new Set(editable.areaIds) : null,
      processes: editable?.processIds ? new Set(editable.processIds) : null,
    }),
    [editable],
  );
  const canEditProcess = useCallback(
    (processId: string) =>
      !editableSets.processes || editableSets.processes.has(processId),
    [editableSets],
  );
  const canEditArea = useCallback(
    (areaId: string) => !editableSets.areas || editableSets.areas.has(areaId),
    [editableSets],
  );
  const statuses =
    metaState?.statuses?.length ? metaState.statuses : DEFAULT_CATALOG.statuses;
  const dimensionsCatalog = metaState?.dimensions?.length
    ? metaState.dimensions
    : DEFAULT_CATALOG.dimensions;

  /**
   * Envia só o que mudou (PATCH), informando a versão (`base`) em que a
   * alteração se baseou. Nunca envia o documento inteiro.
   */
  const persist = useCallback(
    (
      patch: PanoramaPatch,
      base: string | undefined,
      onSaved?: SaveCallback,
    ) => {
      saves.count += 1;
      saves.pending += 1;

      const save = async () => {
        const baseUpdatedAt = latestOwnVersion(base);
        const response = await apiSave("/api/panorama", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...patch, baseUpdatedAt }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as {
            error?: string;
            code?: string;
            state?: ServerState;
          } | null;
          // Versão antiga: mostra o estado atual, que vem na própria recusa.
          if (body?.state && saves.pending === 1) {
            queryClient.setQueryData<ServerState>(QUERY_KEY, normalizeServerState(body.state));
          }
          throw new SaveError(
            body?.error || SAVE_ERROR_FALLBACK,
            response.status,
            body?.code ?? (body?.state ? "stale" : undefined),
          );
        }
        const raw = (await response.json()) as ServerState & {
          savedVersion: string;
          resent?: boolean;
        };
        const { savedVersion, resent: _resent, ...saved } = normalizeServerState(raw);
        void _resent;
        // Reenvio confirmado: o servidor pode estar em versão de outra pessoa que
        // esta tela ainda não viu. Não vira base dos próximos envios (eles
        // recebem 409 e a tela recarrega, em vez de sobrescrever a alteração).
        const resent = raw.resent === true;
        if (!resent && baseUpdatedAt && baseUpdatedAt !== savedVersion) {
          saves.successors.set(baseUpdatedAt, savedVersion);
        }
        queryClient.setQueryData<ServerState>(QUERY_KEY, (current) =>
          // Há alterações mais novas na fila: mantém o que está na tela.
          saves.pending > 1 && current
            ? {
                ...saved,
                data: current.data,
                updatedAt: resent ? current.updatedAt : savedVersion,
              }
            : saved,
        );
      };

      saves.queue = saves.queue
        .then(save)
        .then(() => {
          onSaved?.(true);
        })
        .catch((error: unknown) => {
          const message = friendlySaveError(error);
          const handled = onSaved?.(false, message) === true;
          // Volta ao estado do servidor se alguma escrita falhar.
          void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
          // Quem chamou já mostrou o erro (ex.: o formulário de ação).
          if (handled) return;
          toast({
            title: "Alteração não salva",
            description: message,
            type: "error",
          });
        })
        .finally(() => {
          saves.pending -= 1;
          if (saves.pending === 0) saves.successors.clear();
        });
    },
    [queryClient, toast],
  );

  const mutate = useCallback(
    (
      updater: (previous: PanoramaData) => PanoramaData,
      onSaved?: SaveCallback,
    ) => {
      // Dados e versão saem juntos do cache (o render pode estar um passo atrás).
      const current = queryClient.getQueryData<ServerState>(QUERY_KEY);
      // Dados ainda não carregados: nunca grava a partir de um documento vazio
      // (incidente de 06/12/2026, que apagou o Panorama inteiro).
      if (!current?.data || !current.updatedAt) {
        const message = "Os dados ainda estão carregando. Aguarde um instante e tente de novo.";
        void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
        if (onSaved?.(false, message) !== true) {
          toast({ title: "Alteração não salva", description: message, type: "error" });
        }
        return;
      }
      const updated = updater(current.data);
      // Nada mudou: não grava.
      if (updated === current.data) {
        onSaved?.(true);
        return;
      }
      const patch = buildPanoramaPatch(current.data, updated);
      // Nada mudou de fato (ex.: lista recriada com os mesmos itens): não grava.
      if (isEmptyPatch(patch)) {
        onSaved?.(true);
        return;
      }
      const next = { ...updated, updatedAt: nowIso() };
      queryClient.setQueryData<ServerState>(QUERY_KEY, {
        ...current,
        data: next,
        updatedAt: current.updatedAt,
      });
      persist(patch, current.updatedAt, onSaved);
    },
    [queryClient, persist, toast],
  );

  const addArea = useCallback(
    (input: AreaInput) => {
      const area: Area = {
        id: uid("area"),
        name: input.name.trim(),
        color: input.color,
      };
      mutate((previous) => ({
        ...previous,
        areas: [...previous.areas, area],
      }));
      return area;
    },
    [mutate],
  );

  const updateArea = useCallback(
    (id: string, input: AreaInput) => {
      mutate((previous) => ({
        ...previous,
        areas: previous.areas.map((area) =>
          area.id === id
            ? { ...area, name: input.name.trim(), color: input.color }
            : area,
        ),
      }));
    },
    [mutate],
  );

  const removeArea = useCallback(
    (id: string) => {
      const linked = data.processes.filter(
        (process) => process.areaId === id,
      ).length;

      if (linked > 0) {
        return {
          ok: false,
          reason: `Esta área tem ${linked} ${
            linked === 1 ? "processo vinculado" : "processos vinculados"
          }. Mova os processos para outra área antes de excluir.`,
        };
      }

      mutate((previous) => ({
        ...previous,
        areas: previous.areas.filter((area) => area.id !== id),
      }));
      return { ok: true };
    },
    [data.processes, mutate],
  );

  const moveArea = useCallback(
    (id: string, direction: -1 | 1) => {
      mutate((previous) => {
        const index = previous.areas.findIndex((area) => area.id === id);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= previous.areas.length) {
          return previous;
        }
        const areas = [...previous.areas];
        [areas[index], areas[target]] = [areas[target], areas[index]];
        return { ...previous, areas };
      });
    },
    [mutate],
  );

  const reorderAreas = useCallback(
    (fromIndex: number, toIndex: number) => {
      mutate((previous) => {
        if (
          fromIndex === toIndex ||
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= previous.areas.length ||
          toIndex >= previous.areas.length
        ) {
          return previous;
        }
        const areas = [...previous.areas];
        const [moved] = areas.splice(fromIndex, 1);
        areas.splice(toIndex, 0, moved);
        return { ...previous, areas };
      });
    },
    [mutate],
  );

  const addProcess = useCallback(
    (input: ProcessInput) => {
      const process: Process = {
        id: uid("process"),
        ...input,
        name: input.name.trim(),
        manager: input.manager.trim(),
        scope: input.scope.trim(),
        updatedAt: nowIso(),
      };
      mutate((previous) => ({
        ...previous,
        processes: [...previous.processes, process],
      }));
      return process;
    },
    [mutate],
  );

  const updateProcess = useCallback(
    (id: string, input: ProcessInput) => {
      mutate((previous) => ({
        ...previous,
        processes: previous.processes.map((process) =>
          process.id === id
            ? {
                ...process,
                ...input,
                name: input.name.trim(),
                manager: input.manager.trim(),
                scope: input.scope.trim(),
                updatedAt: nowIso(),
              }
            : process,
        ),
        // As ações guardam a área própria: ao mover o processo de área, elas
        // acompanham, senão Panorama e Plano de Ação passam a divergir.
        actions: previous.actions.map((action) =>
          action.processId === id && action.areaId !== input.areaId
            ? { ...action, areaId: input.areaId }
            : action,
        ),
      }));
    },
    [mutate],
  );

  const removeProcess = useCallback(
    (id: string) => {
      mutate((previous) => ({
        ...previous,
        processes: previous.processes.filter((process) => process.id !== id),
        actions: previous.actions.filter((action) => action.processId !== id),
      }));
    },
    [mutate],
  );

  const setProcessStatus = useCallback(
    (id: string, status: string) => {
      mutate((previous) => ({
        ...previous,
        processes: previous.processes.map((process) =>
          process.id === id
            ? { ...process, status, updatedAt: nowIso() }
            : process,
        ),
      }));
    },
    [mutate],
  );

  const toggleDimension = useCallback(
    (id: string, dimension: string) => {
      mutate((previous) => ({
        ...previous,
        processes: previous.processes.map((process) => {
          if (process.id !== id) return process;
          const hasDimension = process.dimensions.includes(dimension);
          return {
            ...process,
            dimensions: hasDimension
              ? process.dimensions.filter((item) => item !== dimension)
              : [...process.dimensions, dimension],
            updatedAt: nowIso(),
          };
        }),
      }));
    },
    [mutate],
  );

  const addAction = useCallback(
    (input: ActionInput, onSaved?: SaveCallback) => {
      const action: Action = {
        id: nextActionId(
          queryClient.getQueryData<ServerState>(QUERY_KEY)?.data?.actions ?? [],
        ),
        ...cleanActionInput(input),
        createdAt: nowIso(),
      };
      mutate(
        (previous) => ({
          ...previous,
          actions: [...previous.actions, action],
        }),
        onSaved,
      );
      return action;
    },
    [mutate, queryClient],
  );

  const updateAction = useCallback(
    (id: string, input: ActionInput, onSaved?: SaveCallback) => {
      mutate(
        (previous) => ({
          ...previous,
          actions: previous.actions.map((action) =>
            action.id === id
              ? { ...action, ...cleanActionInput(input) }
              : action,
          ),
        }),
        onSaved,
      );
    },
    [mutate],
  );

  const updateActions = useCallback(
    (entries: { id: string; input: ActionInput }[], onSaved?: SaveCallback) => {
      if (entries.length === 0) return;
      const inputs = new Map(entries.map(({ id, input }) => [id, cleanActionInput(input)]));
      mutate(
        (previous) => ({
          ...previous,
          actions: previous.actions.map((action) => {
            const input = inputs.get(action.id);
            return input ? { ...action, ...input } : action;
          }),
        }),
        onSaved,
      );
    },
    [mutate],
  );

  const restoreAction = useCallback(
    (snapshot: Action, onSaved?: SaveCallback) => {
      const restored: Action = {
        ...snapshot,
        ...cleanActionInput(snapshot),
        id: snapshot.id,
        createdAt: snapshot.createdAt || nowIso(),
      };
      mutate(
        (previous) => ({
          ...previous,
          actions: previous.actions.some((action) => action.id === restored.id)
            ? previous.actions.map((action) =>
                action.id === restored.id ? restored : action,
              )
            : [...previous.actions, restored],
        }),
        onSaved,
      );
    },
    [mutate],
  );

  const removeActions = useCallback(
    (ids: string[]) => {
      const toRemove = new Set(ids);
      mutate((previous) => ({
        ...previous,
        actions: previous.actions.filter((action) => !toRemove.has(action.id)),
      }));
    },
    [mutate],
  );

  const removeAction = useCallback(
    (id: string) => removeActions([id]),
    [removeActions],
  );

  // Exclusões com desfazer: as ações ficam no cache (e no servidor) até a
  // confirmação, só escondidas da tela. Assim desfazer não recria registros nem
  // reaproveita IDs, e gravações feitas no meio do caminho continuam válidas.
  const pendingDeletesRef = useRef(
    new Map<number, { ids: string[]; timer: ReturnType<typeof setTimeout> }>(),
  );
  const pendingDeleteSeqRef = useRef(0);
  const [hiddenActionIds, setHiddenActionIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const syncHiddenActions = useCallback(() => {
    const hidden = new Set<string>();
    for (const pending of pendingDeletesRef.current.values()) {
      for (const id of pending.ids) hidden.add(id);
    }
    setHiddenActionIds(hidden);
  }, []);

  const commitPendingDelete = useCallback(
    (token: number) => {
      const pending = pendingDeletesRef.current.get(token);
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingDeletesRef.current.delete(token);
      removeActions(pending.ids);
      syncHiddenActions();
    },
    [removeActions, syncHiddenActions],
  );

  const scheduleRemoveActions = useCallback(
    (ids: string[]): PendingActionsDelete => {
      const unique = [...new Set(ids)];
      pendingDeleteSeqRef.current += 1;
      const token = pendingDeleteSeqRef.current;
      pendingDeletesRef.current.set(token, {
        ids: unique,
        timer: setTimeout(() => commitPendingDelete(token), UNDO_DELETE_MS),
      });
      syncHiddenActions();
      return {
        ids: unique,
        undo: () => {
          const pending = pendingDeletesRef.current.get(token);
          if (!pending) return false;
          clearTimeout(pending.timer);
          pendingDeletesRef.current.delete(token);
          syncHiddenActions();
          return true;
        },
        commit: () => commitPendingDelete(token),
      };
    },
    [commitPendingDelete, syncHiddenActions],
  );

  const flushPendingDeletes = useCallback(() => {
    for (const token of [...pendingDeletesRef.current.keys()]) {
      commitPendingDelete(token);
    }
  }, [commitPendingDelete]);

  // Saindo da página (ou do app) com exclusões na janela: envia antes de sair.
  const flushRef = useRef(flushPendingDeletes);
  useEffect(() => {
    flushRef.current = flushPendingDeletes;
  }, [flushPendingDeletes]);
  useEffect(() => {
    const flush = () => flushRef.current();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  const visibleActions = useMemo(
    () =>
      hiddenActionIds.size === 0
        ? data.actions
        : data.actions.filter((action) => !hiddenActionIds.has(action.id)),
    [data.actions, hiddenActionIds],
  );

  const saveCatalog = useCallback(
    async (catalog: PanoramaMeta) => {
      try {
        const response = await apiFetch("/api/panorama/meta", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(catalog),
        });
        if (!response.ok) return false;
        const saved = (await response.json()) as PanoramaMeta;
        queryClient.setQueryData(META_QUERY_KEY, saved);
        return true;
      } catch {
        return false;
      }
    },
    [queryClient],
  );

  const exportProcessesCsv = useCallback(() => {
    const areaById = new Map(data.areas.map((area) => [area.id, area.name]));
    const rows: (string | number)[][] = [
      [
        "Área",
        "Processo",
        "Status",
        "Dimensões",
        "Gestor",
        "Escopo",
        "Atualizado em",
      ],
      ...data.processes.map((process) => [
        areaById.get(process.areaId) ?? "—",
        process.name,
        statusInfo(process.status, statuses).label,
        process.dimensions
          .map(
            (dimension) => dimensionInfo(dimension, dimensionsCatalog).shortLabel,
          )
          .join(" · "),
        process.manager,
        process.scope,
        process.updatedAt,
      ]),
    ];
    downloadCsv(`panorama-processos-${stamp()}.csv`, rows);
  }, [data.areas, data.processes, dimensionsCatalog, statuses]);

  const exportActionsCsv = useCallback((items?: Action[]) => {
    const areaById = new Map(data.areas.map((area) => [area.id, area.name]));
    const processById = new Map(
      data.processes.map((process) => [process.id, process.name]),
    );
    const rows: (string | number)[][] = [
      [
        "ID",
        "Área",
        "Processo",
        "Problema / oportunidade",
        "Ação proposta",
        "Responsável",
        "Prioridade",
        "Status",
        "Início",
        "Prazo",
        "% concluído",
        "Etapas",
        "Observações",
      ],
      ...(items ?? visibleActions).map((action) => [
        action.id,
        areaById.get(action.areaId) ?? "—",
        processById.get(action.processId) ?? "—",
        action.problem,
        action.action,
        formatResponsibles(action.responsibles),
        action.priority,
        // Status exibido: "atrasada" vem do prazo vencido.
        effectiveActionStatus(action),
        action.startDate,
        action.dueDate,
        `${action.progress}%`,
        action.steps
          .map(
            (step) =>
              `${step.done ? "[x]" : "[ ]"} ${step.title} (${formatDate(step.dueDate)})${step.notes ? ` - ${step.notes}` : ""}`,
          )
          .join(" | "),
        action.notes,
      ]),
    ];
    downloadCsv(`panorama-plano-de-acao-${stamp()}.csv`, rows);
  }, [data.areas, data.processes, visibleActions]);

  const exportAreasCsv = useCallback(() => {
    const rows: (string | number)[][] = [
      ["Ordem", "Área", "Cor", "Processos"],
      ...data.areas.map((area, index) => [
        index + 1,
        area.name,
        area.color,
        data.processes.filter((process) => process.areaId === area.id).length,
      ]),
    ];
    downloadCsv(`panorama-areas-${stamp()}.csv`, rows);
  }, [data.areas, data.processes]);

  const value = useMemo<PanoramaContextValue>(
    () => ({
      areas: data.areas,
      processes: data.processes,
      actions: visibleActions,
      statuses,
      dimensionsCatalog,
      updatedAt: data.updatedAt,
      hydrated: isSuccess,
      permissions,
      canEditProcess,
      canEditArea,
      addArea,
      updateArea,
      removeArea,
      moveArea,
      reorderAreas,
      addProcess,
      updateProcess,
      removeProcess,
      setProcessStatus,
      toggleDimension,
      addAction,
      updateAction,
      updateActions,
      restoreAction,
      removeAction,
      removeActions,
      scheduleRemoveActions,
      flushPendingDeletes,
      saveCatalog,
      exportProcessesCsv,
      exportActionsCsv,
      exportAreasCsv,
    }),
    [
      addAction,
      addArea,
      addProcess,
      canEditArea,
      canEditProcess,
      data,
      dimensionsCatalog,
      exportActionsCsv,
      exportAreasCsv,
      exportProcessesCsv,
      flushPendingDeletes,
      isSuccess,
      moveArea,
      permissions,
      removeAction,
      removeActions,
      removeArea,
      removeProcess,
      reorderAreas,
      saveCatalog,
      scheduleRemoveActions,
      setProcessStatus,
      statuses,
      toggleDimension,
      updateAction,
      updateActions,
      restoreAction,
      updateArea,
      updateProcess,
      visibleActions,
    ],
  );

  return (
    <PanoramaContext.Provider value={value}>
      {children}
    </PanoramaContext.Provider>
  );
}

export function usePanorama() {
  const context = useContext(PanoramaContext);
  if (!context) {
    throw new Error("usePanorama deve ser usado dentro de PanoramaProvider");
  }
  return context;
}
