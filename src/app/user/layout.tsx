import {
  SessionGate,
  SessionHeader,
  SessionPanoramaProvider,
} from "@/components/session-gate";
import type { ReactNode } from "react";

// A sessão é lida no cliente (`SessionGate`) para montar o menu da conta e
// proteger a área — funciona na web e no app desktop (export estático).
export default function UserLayout({ children }: { children: ReactNode }) {
  return (
    <SessionGate require="user">
      <SessionPanoramaProvider>
        <div className="min-h-screen font-sans">
          <SessionHeader />
          <main className="mx-auto max-w-375 px-4 py-6 sm:px-6">
            {children}
          </main>
        </div>
      </SessionPanoramaProvider>
    </SessionGate>
  );
}
