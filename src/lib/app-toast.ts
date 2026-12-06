import type { ReactNode } from "react";
import { showToast, type ToastInput, type ToastVariant } from "@/components/ui/toast";

/**
 * Avisos fora da árvore React (ex.: a grade de dados), no mesmo Sonner do app.
 * Mesma forma de chamar do `toast` do Sonner: `appToast.error("...", { description })`.
 */

export type AppToastOptions = Pick<ToastInput, "description" | "action" | "timeout">;

function show(type: ToastVariant, title: ReactNode, options?: AppToastOptions) {
  return showToast({ ...options, title, type });
}

export const appToast = Object.assign(
  (title: ReactNode, options?: AppToastOptions) => show("info", title, options),
  {
    info: (title: ReactNode, options?: AppToastOptions) =>
      show("info", title, options),
    success: (title: ReactNode, options?: AppToastOptions) =>
      show("success", title, options),
    error: (title: ReactNode, options?: AppToastOptions) =>
      show("error", title, options),
  },
);
