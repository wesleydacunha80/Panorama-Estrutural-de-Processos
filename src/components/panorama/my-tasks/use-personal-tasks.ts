"use client";

import { useCallback } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, apiFetch, apiSave, shouldRetryRead } from "@/lib/api";
import type {
  PersonalTask,
  PersonalTaskCreate,
  PersonalTaskRange,
  PersonalTaskUpdate,
} from "@/lib/panorama/personal-tasks";

export const PERSONAL_TASKS_KEY = ["personal-tasks"] as const;

/** Id provisório enquanto a criação não volta do servidor. */
export const isPendingTask = (task: PersonalTask) => task.id.startsWith("tmp-");

async function errorMessage(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error || fallback;
}

async function fetchTasks(range: PersonalTaskRange): Promise<PersonalTask[]> {
  const params = new URLSearchParams();
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  const query = params.size ? `?${params}` : "";
  const response = await apiFetch(`/api/tarefas${query}`, { cache: "no-store" });
  if (!response.ok) {
    throw new ApiError(
      await errorMessage(response, "Não foi possível carregar as tarefas."),
      response.status,
    );
  }
  return ((await response.json()) as { tasks: PersonalTask[] }).tasks;
}

type Result = { ok: true; task?: PersonalTask } | { ok: false; error: string };

const OFFLINE = "Sem conexão com o servidor. Tente de novo em instantes.";

/**
 * Tarefas pessoais (aba Tarefas): em aberto + concluídas com prazo no período do
 * filtro (`range`). Toda alteração aparece na hora (otimista) em todos os
 * períodos em cache e volta ao estado do servidor se ele recusar.
 */
export function usePersonalTasks(range: PersonalTaskRange = { from: "", to: "" }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...PERSONAL_TASKS_KEY, range.from, range.to],
    queryFn: () => fetchTasks(range),
    // Trocar o período mantém a lista anterior até a nova chegar (sem piscar o skeleton).
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: shouldRetryRead,
  });

  const setTasks = useCallback(
    (update: (tasks: PersonalTask[]) => PersonalTask[]) =>
      queryClient.setQueriesData<PersonalTask[]>({ queryKey: PERSONAL_TASKS_KEY }, (current) =>
        current ? update(current) : current,
      ),
    [queryClient],
  );

  const resync = useCallback(
    () => queryClient.invalidateQueries({ queryKey: PERSONAL_TASKS_KEY }),
    [queryClient],
  );

  const create = useCallback(
    async (input: PersonalTaskCreate): Promise<Result> => {
      const now = new Date().toISOString();
      const temp: PersonalTask = {
        id: `tmp-${crypto.randomUUID()}`,
        title: input.title.trim(),
        notes: (input.notes ?? "").trim(),
        dueDate: input.dueDate,
        done: false,
        doneAt: null,
        createdAt: now,
        updatedAt: now,
      };
      setTasks((tasks) => [...tasks, temp]);
      try {
        const response = await apiFetch("/api/tarefas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (!response.ok) {
          setTasks((tasks) => tasks.filter((task) => task.id !== temp.id));
          return { ok: false, error: await errorMessage(response, "A tarefa não foi criada.") };
        }
        const { task } = (await response.json()) as { task: PersonalTask };
        setTasks((tasks) => tasks.map((item) => (item.id === temp.id ? task : item)));
        return { ok: true, task };
      } catch {
        setTasks((tasks) => tasks.filter((task) => task.id !== temp.id));
        return { ok: false, error: OFFLINE };
      }
    },
    [setTasks],
  );

  const update = useCallback(
    async (id: string, patch: PersonalTaskUpdate): Promise<Result> => {
      const now = new Date().toISOString();
      setTasks((tasks) =>
        tasks.map((task) =>
          task.id === id
            ? {
                ...task,
                ...patch,
                doneAt:
                  patch.done === undefined ? task.doneAt : patch.done ? now : null,
                updatedAt: now,
              }
            : task,
        ),
      );
      try {
        // PATCH com os valores finais: repetir não muda o resultado.
        const response = await apiSave(`/api/tarefas/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!response.ok) {
          void resync();
          return { ok: false, error: await errorMessage(response, "A alteração não foi salva.") };
        }
        const { task } = (await response.json()) as { task: PersonalTask };
        setTasks((tasks) => tasks.map((item) => (item.id === id ? task : item)));
        return { ok: true, task };
      } catch {
        void resync();
        return { ok: false, error: OFFLINE };
      }
    },
    [resync, setTasks],
  );

  const remove = useCallback(
    async (id: string): Promise<Result> => {
      setTasks((tasks) => tasks.filter((task) => task.id !== id));
      try {
        const response = await apiSave(`/api/tarefas/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        // 404: já não existia (ex.: excluída em outra aba).
        if (!response.ok && response.status !== 404) {
          void resync();
          return { ok: false, error: await errorMessage(response, "A tarefa não foi excluída.") };
        }
        return { ok: true };
      } catch {
        void resync();
        return { ok: false, error: OFFLINE };
      }
    },
    [resync, setTasks],
  );

  return {
    tasks: query.data ?? [],
    status: query.status,
    isRefetchError: query.isError && query.data !== undefined,
    refetch: query.refetch,
    create,
    update,
    remove,
  };
}
