"use client";

import type { ReactNode } from "react";
import { toast as sonner } from "sonner";

/**
 * Avisos do app sobre o Sonner (o `<Toaster />` do shadcn fica em
 * `app/providers.tsx`). Mantém a forma de chamar antiga: `toast({ title, ... })`.
 */

export type ToastVariant = "info" | "success" | "error";

export interface ToastInput {
  title?: ReactNode;
  description?: ReactNode;
  type?: ToastVariant;
  timeout?: number;
  action?: {
    label: ReactNode;
    onClick?: () => void;
  };
}

export function showToast(input: ToastInput): string | number {
  return sonner[input.type ?? "info"](input.title ?? "Aviso", {
    description: input.description,
    duration: input.timeout ?? 4500,
    // O Sonner fecha o aviso depois de executar a ação.
    action: input.action
      ? { label: input.action.label, onClick: () => input.action?.onClick?.() }
      : undefined,
  });
}

const value = { toast: showToast };

export function useToast() {
  return value;
}
