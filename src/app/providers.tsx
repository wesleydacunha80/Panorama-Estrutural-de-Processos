"use client";

import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { ThemeProvider } from "next-themes";
import { AndroidBackButton } from "@/components/android-back-button";
import { DesktopUpdater } from "@/components/desktop-updater";
import { Toaster } from "@/components/ui/sonner";
import { ImpersonationBubble } from "@/components/impersonation-bubble";
import { IS_ANDROID_APP, IS_TAURI, shouldRetryRead } from "@/lib/api";

let browserQueryClient: QueryClient | undefined;

function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: shouldRetryRead } } });
}

function getQueryClient() {
  // Isolate server renders; keep a single client-side cache across renders.
  if (typeof window === "undefined") return createQueryClient();
  browserQueryClient ??= createQueryClient();
  return browserQueryClient;
}

export function Providers({ children }: { children: ReactNode }) {
  const queryClient = getQueryClient();

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      // O script inline só precisa rodar no HTML do servidor; no cliente vira
      // `text/plain` para o React não avisar sobre <script> renderizado.
      scriptProps={{
        type: typeof window === "undefined" ? "text/javascript" : "text/plain",
      }}
    >
      <QueryClientProvider client={queryClient}>
        {IS_ANDROID_APP ? <AndroidBackButton /> : null}
        {IS_TAURI && !IS_ANDROID_APP ? <DesktopUpdater /> : null}
        {children}
        <ImpersonationBubble />
        {/* Acima da barra de abas inferior (celular), como o aviso antigo. */}
        <Toaster
          richColors
          offset={{ bottom: "calc(2rem + var(--bottom-nav-height, 0px))", right: "2rem" }}
          mobileOffset={{ bottom: "calc(1rem + var(--bottom-nav-height, 0px))" }}
        />
        {process.env.NODE_ENV === "development" ? (
          <ReactQueryDevtools initialIsOpen={false} />
        ) : null}
      </QueryClientProvider>
    </ThemeProvider>
  );
}
