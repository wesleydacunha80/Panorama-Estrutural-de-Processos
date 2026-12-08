"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/toast";
import { apiSave } from "@/lib/api";
import {
  applyHeadcountChange,
  type HeadcountChange,
  type HeadcountData,
  type WorkShiftInput,
} from "./headcount";
import { headcountQueryOptions } from "./headcount-query";
import { HEADCOUNT_QUERY_KEY } from "./store";

const EMPTY: HeadcountData = { shifts: [], targets: [], counts: [] };

async function send(path: string, method: string, body?: unknown) {
  const response = await apiSave(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Termina de salvar mesmo se a página for fechada ou recarregada.
    keepalive: true,
  });
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? "Não foi possível salvar.");
  }
}

/** Último envio de cada campo: o mesmo campo salva em ordem; os demais, em paralelo. */
const lastSave = new Map<string, Promise<void>>();

const fieldKey = (input: HeadcountChange) =>
  `${input.processId}|${"target" in input ? "" : input.shiftId}`;

/** Valor atual do campo alterado (`null` = sem objetivo / escala não vinculada). */
function fieldValue(data: HeadcountData, input: HeadcountChange): number | null {
  if ("target" in input) {
    return data.targets.find((row) => row.processId === input.processId)?.target ?? null;
  }
  return (
    data.counts.find((row) => row.processId === input.processId && row.shiftId === input.shiftId)
      ?.people ?? null
  );
}

/** A mesma alteração com outro valor (desfaz a otimista). */
function withValue(input: HeadcountChange, value: number | null): HeadcountChange {
  return "target" in input
    ? { processId: input.processId, target: value }
    : { processId: input.processId, shiftId: input.shiftId, people: value };
}

/**
 * Envios ainda pendentes de cada campo, em ordem, com o valor anterior a cada um.
 * Na falha, só o campo que falhou volta ao último valor salvo, sem desfazer
 * outras alterações otimistas.
 */
type Pending = { previous: number | null };
const pending = new Map<string, Pending[]>();

function sendChange(input: HeadcountChange): Promise<void> {
  const key = fieldKey(input);
  const request = () => send("/api/demograma", "PUT", input);
  const previous = lastSave.get(key);
  const current = previous ? previous.then(request, request) : request();
  lastSave.set(key, current);
  const clear = () => {
    if (lastSave.get(key) === current) lastSave.delete(key);
  };
  current.then(clear, clear);
  return current;
}

const shiftPath = (id: string) => `/api/demograma/escalas/${encodeURIComponent(id)}`;

/** Dados da aba Pessoas. O tempo real é tratado no `PanoramaProvider`. */
export function useHeadcount() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const query = useQuery(headcountQueryOptions);

  const refresh = () => queryClient.invalidateQueries({ queryKey: HEADCOUNT_QUERY_KEY });

  const change = useMutation({
    mutationKey: HEADCOUNT_QUERY_KEY,
    mutationFn: sendChange,
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: HEADCOUNT_QUERY_KEY });
      const current = queryClient.getQueryData<HeadcountData>(HEADCOUNT_QUERY_KEY);
      if (!current) return undefined;
      const entry: Pending = { previous: fieldValue(current, input) };
      const key = fieldKey(input);
      pending.set(key, [...(pending.get(key) ?? []), entry]);
      queryClient.setQueryData<HeadcountData>(HEADCOUNT_QUERY_KEY, applyHeadcountChange(current, input));
      return { key, entry };
    },
    onSettled: (_data, error, input, context) => {
      if (context) {
        const list = pending.get(context.key) ?? [];
        const index = list.indexOf(context.entry);
        if (error && index >= 0) {
          const next = list[index + 1];
          // Há envio seguinte do mesmo campo: ele passa a desfazer para o último valor salvo.
          if (next) next.previous = context.entry.previous;
          else {
            queryClient.setQueryData<HeadcountData>(
              HEADCOUNT_QUERY_KEY,
              (current) => current && applyHeadcountChange(current, withValue(input, context.entry.previous)),
            );
          }
        }
        const rest = list.filter((entry) => entry !== context.entry);
        if (rest.length) pending.set(context.key, rest);
        else pending.delete(context.key);
      }
      // Só busca depois do último envio, para não desfazer o que ainda está sendo salvo.
      if (queryClient.isMutating({ mutationKey: HEADCOUNT_QUERY_KEY }) === 1) return refresh();
    },
  });

  return {
    data: query.data ?? EMPTY,
    loaded: query.data !== undefined,
    failed: query.isError && query.data === undefined,
    /** Já carregou, mas a última atualização falhou: os dados são de `updatedAt`. */
    stale: query.isError && query.data !== undefined,
    updatedAt: query.dataUpdatedAt,
    fetching: query.isFetching,
    retry: () => void query.refetch(),
    /**
     * Salva uma alteração e diz se deu certo. Na falha, o aviso nomeia o que
     * não foi salvo (`what`, ex.: "Pessoas em Expedição · 6x1") e oferece
     * tentar de novo com o mesmo valor.
     */
    saveChange: function save(input: HeadcountChange, what?: string): Promise<boolean> {
      return change.mutateAsync(input).then(
        () => true,
        (error: unknown) => {
          toast({
            title: what ? `${what}: não salvo` : "Alteração não salva",
            description: error instanceof Error ? error.message : "Tente novamente.",
            type: "error",
            timeout: 10_000,
            action: { label: "Tentar novamente", onClick: () => void save(input, what) },
          });
          return false;
        },
      );
    },
    /** Salva várias alterações sem aviso próprio (a tela resume) e separa as que falharam. */
    saveMany: async (inputs: HeadcountChange[]) => {
      const results = await Promise.allSettled(inputs.map((input) => change.mutateAsync(input)));
      const succeeded: HeadcountChange[] = [];
      const failed: HeadcountChange[] = [];
      results.forEach((result, index) =>
        (result.status === "fulfilled" ? succeeded : failed).push(inputs[index]),
      );
      return { succeeded, failed };
    },
    /** Cria (sem `id`; `input.id` identifica o envio) ou edita; lança erro com o motivo. */
    saveShift: async (input: WorkShiftInput & { id?: string }, id?: string) => {
      await send(id ? shiftPath(id) : "/api/demograma/escalas", id ? "PUT" : "POST", input);
      await refresh();
    },
    removeShift: async (id: string) => {
      await send(shiftPath(id), "DELETE");
      await refresh();
    },
  };
}
