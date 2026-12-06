import {
  SessionGate,
  SessionHeader,
  SessionPanoramaProvider,
} from "@/components/session-gate";
import { HistoryScreen } from "@/components/panorama/history/history-screen";

export const metadata = { title: "Histórico de alterações" };

export default function AdminHistoryPage() {
  return (
    <SessionGate require="admin">
        <SessionPanoramaProvider>
          <div className="flex min-h-screen flex-col bg-background">
            <SessionHeader variant="admin" current="history" />
            <main className="flex-1 bg-background">
              <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
                <div className="flex flex-col gap-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    Administração
                  </p>
                  <h1 className="text-2xl font-semibold tracking-tight">
                    Histórico de alterações
                  </h1>
                  <p className="max-w-2xl text-sm text-muted-foreground">
                    Tudo o que foi criado, alterado ou excluído em ações, processos e
                    áreas nos últimos 30 dias: quem fez, quando e o que mudou. Ações
                    podem voltar a uma versão anterior.
                  </p>
                </div>
                <HistoryScreen />
              </div>
            </main>
          </div>
        </SessionPanoramaProvider>
    </SessionGate>
  );
}
