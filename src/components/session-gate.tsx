"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { authClient } from "@/lib/auth-client";
import { redirectFor, type SessionRequirement } from "@/lib/session-access";
import { PanoramaProvider } from "@/lib/panorama/store";

type SessionData = NonNullable<ReturnType<typeof authClient.useSession>["data"]>;

export type { SessionRequirement };

const SessionContext = createContext<SessionData | null>(null);

/** Sessão garantida por um `<SessionGate>` acima na árvore. */
export function useCurrentSession(): SessionData {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useCurrentSession precisa de um <SessionGate>.");
  return session;
}

/**
 * Protege a área no cliente: funciona igual na web e no app desktop (export
 * estático, sem servidor). Na web o `proxy.ts` ainda barra quem não tem cookie;
 * a autorização real continua nas APIs e nos hooks do Better Auth.
 */
export function SessionGate({
  require = "user",
  children,
}: {
  require?: SessionRequirement;
  children: ReactNode;
}) {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();
  const target = isPending
    ? null
    : !session?.user
      ? "/sign-in"
      : redirectFor(require, session.user.role);

  useEffect(() => {
    if (target) router.replace(target);
  }, [router, target]);

  if (isPending || target || !session) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[50vh] flex-1 items-center justify-center text-sm text-muted-foreground"
      >
        Carregando...
      </div>
    );
  }

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

/** Cabeçalho com o usuário da sessão atual. */
export function SessionHeader(
  props: Omit<Parameters<typeof AppHeader>[0], "user">,
) {
  const { user } = useCurrentSession();
  return (
    <AppHeader
      {...props}
      user={{ name: user.name, email: user.email, role: user.role }}
    />
  );
}

/** Provider do Panorama com o perfil da sessão atual. */
export function SessionPanoramaProvider({ children }: { children: ReactNode }) {
  const { user } = useCurrentSession();
  return <PanoramaProvider role={user.role}>{children}</PanoramaProvider>;
}

/** Envia para a área inicial do perfil (ou ao login). */
export function SessionRedirect() {
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  useEffect(() => {
    if (isPending) return;
    if (!session?.user) router.replace("/sign-in");
    else router.replace(session.user.role === "admin" ? "/admin" : "/user/dashboard");
  }, [isPending, router, session]);

  return null;
}

/** Redirecionamento simples no cliente (o export estático não tem `redirect()` de servidor). */
export function ClientRedirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(to);
  }, [router, to]);
  return null;
}
