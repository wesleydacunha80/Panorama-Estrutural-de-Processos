"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/** Primeira verificação logo após abrir; depois, periodicamente (o app vive no tray). */
const FIRST_CHECK_DELAY_MS = 5_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const TOAST_ID = "desktop-update";

/**
 * App desktop (Tauri): procura versão nova no endpoint do updater e oferece
 * instalar. O download é verificado com a chave pública do tauri.conf.json.
 * Falhas de rede/endpoint são silenciosas: atualizar nunca bloqueia o uso.
 */
export function DesktopUpdater() {
  useEffect(() => {
    let cancelled = false;
    let busy = false;
    let notifiedVersion: string | null = null;

    async function install(update: import("@tauri-apps/plugin-updater").Update) {
      busy = true;
      let total = 0;
      let received = 0;
      toast.loading("Baixando atualização…", { id: TOAST_ID, duration: Infinity });
      try {
        await update.downloadAndInstall((event) => {
          if (event.event === "Started") total = event.data.contentLength ?? 0;
          if (event.event === "Progress" && total > 0) {
            received += event.data.chunkLength;
            const pct = Math.min(100, Math.round((received / total) * 100));
            toast.loading(`Baixando atualização… ${pct}%`, { id: TOAST_ID, duration: Infinity });
          }
        });
        toast.loading("Instalando e reiniciando…", { id: TOAST_ID, duration: Infinity });
        // No Windows o instalador já encerra o app; nos demais, reinicia aqui.
        const { relaunch } = await import("@tauri-apps/plugin-process");
        await relaunch();
      } catch (error) {
        busy = false;
        notifiedVersion = null;
        console.error("[updater] falha ao instalar", error);
        toast.error("Não foi possível instalar a atualização. Tente novamente mais tarde.", {
          id: TOAST_ID,
          duration: 8_000,
        });
      }
    }

    async function checkForUpdate() {
      if (busy) return;
      try {
        const { check } = await import("@tauri-apps/plugin-updater");
        const update = await check();
        if (cancelled || !update || update.version === notifiedVersion) return;
        notifiedVersion = update.version;
        toast.info(`Nova versão disponível: ${update.version}`, {
          id: TOAST_ID,
          description: "O app será reiniciado para concluir a atualização.",
          duration: Infinity,
          action: { label: "Atualizar", onClick: () => void install(update) },
          cancel: { label: "Depois", onClick: () => {} },
        });
      } catch (error) {
        // Sem endpoint (build local/dev), offline ou release sem latest.json.
        console.warn("[updater] verificação ignorada", error);
      }
    }

    const first = window.setTimeout(() => void checkForUpdate(), FIRST_CHECK_DELAY_MS);
    const interval = window.setInterval(() => void checkForUpdate(), CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, []);

  return null;
}
