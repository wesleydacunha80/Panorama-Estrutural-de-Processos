"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Mesma chave da consulta principal do `PanoramaProvider` (store.tsx). O store
 * só expõe `hydrated`, então o estado de erro é lido direto do cache, sem alterar
 * a consulta. Se a chave mudar lá, atualize aqui.
 */
const PANORAMA_QUERY_KEY = ["panorama-data"] as const;

export type PanoramaLoadState = "ready" | "loading" | "error" | "retrying";

/**
 * Situação da carga dos dados do Panorama: "ready" quando já há dados (mesmo
 * que uma atualização em segundo plano tenha falhado); senão carregando, falhou
 * ou tentando de novo depois de uma falha.
 */
export function usePanoramaLoadState(): {
  state: PanoramaLoadState;
  retry: () => void;
} {
  const queryClient = useQueryClient();
  // Só eventos da consulta do Panorama: outra consulta criada durante o render
  // (ex.: a lista de responsáveis no ActionDialog) não pode disparar um update
  // desta página no meio do render de outro componente.
  const subscribe = useCallback(
    (onChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.query.queryKey[0] === PANORAMA_QUERY_KEY[0]) onChange();
      }),
    [queryClient],
  );
  const getSnapshot = useCallback((): PanoramaLoadState => {
    const query = queryClient.getQueryState(PANORAMA_QUERY_KEY);
    if (query?.data !== undefined) return "ready";
    if (query?.status !== "error") return "loading";
    return query.fetchStatus === "fetching" ? "retrying" : "error";
  }, [queryClient]);
  const state = useSyncExternalStore(
    subscribe,
    getSnapshot,
    (): PanoramaLoadState => "loading",
  );

  const retry = useCallback(() => {
    void queryClient.refetchQueries({ queryKey: PANORAMA_QUERY_KEY });
  }, [queryClient]);

  return { state, retry };
}

/** Esqueleto da tela enquanto os dados chegam (sem estado vazio falso). */
export function PlanSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex flex-col gap-4"
    >
      <span className="sr-only">Carregando o plano de ação…</span>
      <div aria-hidden="true" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-9 w-28 max-lg:hidden" />
        </div>
        <div className="grid grid-cols-4 gap-2 lg:flex">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-14 lg:h-8 lg:w-36" />
          ))}
        </div>
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <div className="flex flex-wrap gap-2 border-b p-3">
            <Skeleton className="h-9 w-full sm:max-w-lg sm:flex-1" />
            <Skeleton className="h-9 w-40 max-lg:hidden" />
          </div>
          <div className="flex flex-col divide-y">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 px-4 py-3">
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-24 max-sm:hidden" />
                <Skeleton className="h-5 w-20" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Falha ao buscar os dados: explica e oferece tentar de novo. */
export function PlanLoadError({
  retrying,
  onRetry,
}: {
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-xl bg-card px-4 py-16 text-center ring-1 ring-foreground/10"
    >
      <CloudOff aria-hidden="true" className="size-6 text-muted-foreground" />
      <p className="text-base font-semibold">
        Não foi possível carregar o plano de ação.
      </p>
      <p className="max-w-md text-sm text-muted-foreground">
        Verifique a conexão e tente novamente. Nada do que já foi salvo se perdeu.
      </p>
      <Button
        variant="outline"
        onClick={onRetry}
        disabled={retrying}
        className="gap-1.5"
      >
        <RotateCw
          aria-hidden="true"
          className={retrying ? "size-4 motion-safe:animate-spin" : "size-4"}
        />
        {retrying ? "Tentando…" : "Tentar novamente"}
      </Button>
    </div>
  );
}
