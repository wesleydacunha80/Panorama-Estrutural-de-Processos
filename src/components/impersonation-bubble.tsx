"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { LogOut, VenetianMask, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/auth-client";
import { stopImpersonating } from "@/lib/impersonation";
import { discardAdminToken } from "@/lib/api";

const SIZE = 48;
const MARGIN = 12;
/** Movimento mínimo (px) para o gesto contar como arrasto e não como clique. */
const DRAG_THRESHOLD = 5;
const POSITION_KEY = "panorama.impersonation-bubble";

type Point = { x: number; y: number };

function clamp(point: Point): Point {
  const maxX = window.innerWidth - SIZE - MARGIN;
  const maxY = window.innerHeight - SIZE - MARGIN;
  return {
    x: Math.min(Math.max(point.x, MARGIN), Math.max(maxX, MARGIN)),
    y: Math.min(Math.max(point.y, MARGIN), Math.max(maxY, MARGIN)),
  };
}

function initialPosition(): Point {
  try {
    const saved = JSON.parse(window.localStorage.getItem(POSITION_KEY) ?? "null") as Point | null;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return clamp(saved);
  } catch {
    // posição salva inválida: usa a padrão
  }
  // Canto inferior esquerdo (os avisos ficam no direito), acima da barra de abas do celular.
  return clamp({ x: MARGIN * 2, y: window.innerHeight - SIZE - 96 });
}

/**
 * Bolinha flutuante e arrastável mostrada só durante a impersonação. Clicar
 * abre o painel para encerrar a sessão do usuário e voltar à conta do admin.
 */
export function ImpersonationBubble() {
  const { data } = useSession();
  const impersonating = Boolean(data?.session.impersonatedBy);
  const hasSession = Boolean(data);

  // Desktop: sessão sem impersonação com token de admin esquecido → descarta.
  useEffect(() => {
    if (hasSession && !impersonating) discardAdminToken();
  }, [hasSession, impersonating]);

  if (!impersonating || !data) return null;
  return <Bubble name={data.user.name} email={data.user.email} />;
}

function Bubble({ name, email }: { name: string; email: string }) {
  // Só monta no cliente, depois que a sessão carrega (sem risco de hidratação).
  const [position, setPosition] = useState<Point | null>(() =>
    typeof window === "undefined" ? null : initialPosition(),
  );
  const [open, setOpen] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ start: Point; origin: Point; moved: boolean } | null>(null);

  useEffect(() => {
    const onResize = () => setPosition((current) => (current ? clamp(current) : current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleStop = useCallback(async () => {
    setError(null);
    setIsLeaving(true);
    try {
      const result = await stopImpersonating();
      if (result.error) {
        setError(result.error);
        setIsLeaving(false);
      }
    } catch {
      setError("Não foi possível conectar ao servidor. Tente novamente.");
      setIsLeaving(false);
    }
  }, []);

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!position || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { start: { x: event.clientX, y: event.clientY }, origin: position, moved: false };
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.start.x;
    const dy = event.clientY - state.start.y;
    if (!state.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    state.moved = true;
    setPosition(clamp({ x: state.origin.x + dx, y: state.origin.y + dy }));
  }

  function onPointerUp(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!state) return;
    if (state.moved) {
      setPosition((current) => {
        if (current) window.localStorage.setItem(POSITION_KEY, JSON.stringify(current));
        return current;
      });
    } else {
      setOpen((value) => !value);
    }
  }

  if (!position) return null;

  // Painel abre para o lado com mais espaço.
  const openLeft = position.x > window.innerWidth / 2;
  const openUp = position.y > window.innerHeight / 2;

  return (
    <div
      className="fixed z-[60]"
      style={{ left: position.x, top: position.y, width: SIZE, height: SIZE }}
    >
      <button
        type="button"
        aria-label={`Sessão de ${name}. Abrir opções para voltar à sua conta`}
        aria-expanded={open}
        title="Arraste para mover · clique para voltar à sua conta"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setOpen((value) => !value);
          }
        }}
        className={cn(
          "flex size-12 cursor-grab touch-none items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-primary/25 select-none active:cursor-grabbing",
          "outline-none focus-visible:ring-ring/60",
        )}
      >
        <VenetianMask className="size-5" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Sessão impersonada"
          className={cn(
            "absolute flex w-64 flex-col gap-2 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10",
            openLeft ? "right-full mr-2" : "left-full ml-2",
            openUp ? "bottom-0" : "top-0",
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Você está como</p>
              <p className="truncate font-medium">{name}</p>
              <p className="truncate text-xs text-muted-foreground">{email}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Fechar"
              onClick={() => setOpen(false)}
            >
              <X />
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="button" size="sm" onClick={() => void handleStop()} disabled={isLeaving}>
            <LogOut data-icon="inline-start" />
            {isLeaving ? "Voltando..." : "Voltar para minha conta"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
