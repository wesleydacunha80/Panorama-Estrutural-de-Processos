"use client";

import { authClient } from "@/lib/auth-client";
import { restoreAdminToken, stashAdminToken, USE_BEARER_AUTH } from "@/lib/api";

/**
 * Impersonação do plugin `admin()` do Better Auth.
 *
 * Web: o servidor guarda a sessão do admin no cookie assinado `admin_session` e
 * `stopImpersonating` a restaura. Desktop (bearer): não há cookie; o token do
 * admin fica guardado no cliente e a sessão impersonada é encerrada com `signOut`.
 *
 * Depois de trocar de sessão a navegação é completa (não client-side): o cache do
 * React Query e as telas em <Activity> são do usuário anterior.
 */

type Result = { error: string | null };

export async function startImpersonating(userId: string): Promise<Result> {
  if (USE_BEARER_AUTH) stashAdminToken();
  const result = await authClient.admin.impersonateUser({ userId });
  if (result.error) {
    if (USE_BEARER_AUTH) restoreAdminToken();
    return { error: result.error.message ?? "Não foi possível entrar como este usuário." };
  }
  window.location.replace("/");
  return { error: null };
}

export async function stopImpersonating(): Promise<Result> {
  if (USE_BEARER_AUTH) {
    // Encerra a sessão impersonada no servidor e volta ao token do admin.
    await authClient.signOut().catch(() => null);
    if (!restoreAdminToken()) {
      window.location.replace("/sign-in");
      return { error: null };
    }
  } else {
    const result = await authClient.admin.stopImpersonating();
    if (result.error) {
      return { error: result.error.message ?? "Não foi possível voltar para a sua sessão." };
    }
  }
  window.location.replace("/admin");
  return { error: null };
}
