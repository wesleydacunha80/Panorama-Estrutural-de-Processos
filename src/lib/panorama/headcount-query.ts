import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { ApiError, apiFetch } from "@/lib/api";
import type { HeadcountData } from "./headcount";
import { FALLBACK_REFETCH_MS, HEADCOUNT_QUERY_KEY } from "./store";

export async function fetchHeadcount(): Promise<HeadcountData> {
  const response = await apiFetch("/api/demograma", { cache: "no-store" });
  if (!response.ok) throw new ApiError("Não foi possível carregar o quadro de pessoas.", response.status);
  return (await response.json()) as HeadcountData;
}

/**
 * Consulta da aba Pessoas, compartilhada por `useHeadcount` e pelo pré-carregamento
 * no link da navegação.
 */
export const headcountQueryOptions = queryOptions({
  queryKey: HEADCOUNT_QUERY_KEY,
  queryFn: fetchHeadcount,
  staleTime: 0,
  // Telas escondidas (<Activity>, cacheComponents) desinscrevem a consulta; sem
  // isso o cache era descartado em 5 min e a tela voltava esperando o servidor.
  gcTime: Infinity,
  refetchInterval: FALLBACK_REFETCH_MS,
});

/** Pré-carregamento (hover/foco no link): não repete a busca se os dados têm menos que isso. */
const PREFETCH_FRESH_MS = 30_000;

export function prefetchHeadcount(queryClient: QueryClient) {
  return queryClient.prefetchQuery({ ...headcountQueryOptions, staleTime: PREFETCH_FRESH_MS });
}
