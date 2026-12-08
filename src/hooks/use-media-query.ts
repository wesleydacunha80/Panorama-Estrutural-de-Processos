"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * `true` enquanto a media query casa. No servidor e na hidratação vale
 * `serverValue` (escolha um padrão estável; o alvo principal é o desktop).
 * O listener é removido ao desmontar ou trocar a query.
 */
export function useMediaQuery(query: string, serverValue = false) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
