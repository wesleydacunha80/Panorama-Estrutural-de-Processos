"use client";

import type { Column, RowData } from "@tanstack/react-table";
import * as React from "react";

import type { DataGridFeatures } from "@/lib/data-grid-features";

import { announce } from "@/lib/data-grid-announcer";
import { getColumnLabel } from "@/lib/data-grid-utils";

/** Faixa junto às bordas do grid que rola na horizontal durante o arraste. */
const EDGE_PX = 48;
const MAX_SCROLL_STEP_PX = 18;

/** Linha de onde a coluna vai cair (altura do grid). */
const INDICATOR_CLASS =
  "pointer-events-none fixed top-0 left-0 z-50 w-0.5 rounded-full bg-primary opacity-0";
/** Rótulo da coluna que acompanha o ponteiro (camada flutuante). */
const GHOST_CLASS =
  "pointer-events-none fixed top-0 left-0 z-50 max-w-60 truncate rounded-md bg-popover px-2.5 py-1 text-sm font-medium text-popover-foreground opacity-0 shadow-2xl shadow-black/10 ring-1 ring-foreground/10";

interface Drag {
  x: number;
  y: number;
  /** Já houve movimento desde o início (antes disso não há alvo nem rótulo). */
  moved: boolean;
  grid: HTMLElement | null;
  ghost: HTMLDivElement;
  indicator: HTMLDivElement;
  targetId: string | null;
  frame: number | null;
  cleanup: () => void;
}

/**
 * "Mover ao arrastar" (menu do cabeçalho): a coluna passa a seguir o ponteiro
 * ou o dedo na horizontal; o clique/soltar sobre outro cabeçalho aplica, Esc ou
 * soltar fora do grid cancela. A ordem usa `column.moveTo`, o mesmo
 * `columnOrder` de "Mover para a esquerda/direita".
 */
export function useColumnDrag<TData extends RowData, TValue>({
  column,
  label,
}: {
  column: Column<DataGridFeatures, TData, TValue>;
  label: string;
}) {
  const dragRef = React.useRef<Drag | null>(null);
  const [dragging, setDragging] = React.useState(false);

  const end = React.useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.frame !== null) cancelAnimationFrame(drag.frame);
    drag.cleanup();
    drag.ghost.remove();
    drag.indicator.remove();
    dragRef.current = null;
    document.documentElement.style.removeProperty("cursor");
    setDragging(false);
  }, []);

  const updateOverlay = React.useCallback(() => {
    const drag = dragRef.current;
    if (!drag?.grid || !drag.moved) return;
    drag.ghost.style.opacity = "1";
    drag.ghost.style.transform = `translate3d(${drag.x + 12}px, ${drag.y + 14}px, 0)`;

    // Alvo: o cabeçalho sob o ponteiro, na horizontal (só colunas que aceitam
    // a troca; as fixadas ficam por cima e bloqueiam).
    let targetId: string | null = null;
    let edge = 0;
    for (const cell of drag.grid.querySelectorAll<HTMLElement>(
      '[data-slot="data-grid-header-cell"][data-column-id]',
    )) {
      const rect = cell.getBoundingClientRect();
      if (drag.x < rect.left || drag.x >= rect.right) continue;
      const id = cell.dataset.columnId ?? "";
      const target =
        id !== column.id && column.getCanMoveTo(id) ? column.table.getColumn(id) : undefined;
      if (target) {
        targetId = id;
        // Indo para a direita cai depois do alvo; para a esquerda, antes.
        edge = target.getIndex("center") > column.getIndex("center") ? rect.right : rect.left;
      }
      break;
    }
    // Fora do grid (na vertical) não há alvo: soltar ali cancela.
    const gridRect = drag.grid.getBoundingClientRect();
    if (drag.y < gridRect.top || drag.y > gridRect.bottom) targetId = null;
    drag.targetId = targetId;

    drag.indicator.style.opacity = targetId ? "1" : "0";
    drag.indicator.style.height = `${gridRect.height}px`;
    drag.indicator.style.transform = `translate3d(${edge - 1}px, ${gridRect.top}px, 0)`;
  }, [column]);

  const finish = React.useCallback(() => {
    const targetId = dragRef.current?.targetId;
    if (targetId) {
      const target = column.table.getColumn(targetId);
      column.moveTo(targetId);
      announce(`Coluna ${label} movida para o lugar de ${target ? getColumnLabel(target) : targetId}.`);
    } else {
      announce(`Coluna ${label} não foi movida.`);
    }
    end();
  }, [column, end, label]);

  const start = React.useCallback(
    (anchor: HTMLElement | null) => {
      if (dragRef.current || !column.getCanDrag()) return;
      const rect = anchor?.getBoundingClientRect();

      // Overlay fora do React: continua vivo se o cabeçalho sair da janela
      // virtual quando o grid rola.
      const indicator = document.createElement("div");
      indicator.setAttribute("aria-hidden", "true");
      indicator.className = INDICATOR_CLASS;
      const ghost = document.createElement("div");
      ghost.setAttribute("aria-hidden", "true");
      ghost.className = GHOST_CLASS;
      ghost.textContent = label;
      document.body.append(indicator, ghost);

      const drag: Drag = {
        x: rect ? rect.left + rect.width / 2 : 0,
        y: rect ? rect.top + rect.height / 2 : 0,
        moved: false,
        grid: anchor?.closest<HTMLElement>('[role="grid"]') ?? null,
        ghost,
        indicator,
        targetId: null,
        frame: null,
        cleanup: () => {},
      };
      // Eventos anteriores ao início (o soltar que escolheu o item) não contam.
      const createdAt = performance.now();
      const track = (event: PointerEvent) => {
        drag.x = event.clientX;
        drag.y = event.clientY;
        drag.moved = true;
        updateOverlay();
      };

      const onMove = (event: PointerEvent) => {
        if (event.timeStamp >= createdAt) track(event);
      };
      // O toque/clique que solta a coluna não chega ao grid (não seleciona
      // célula nem abre menu); impedir o padrão também evita os eventos de mouse.
      const onDownCapture = (event: PointerEvent) => {
        event.stopPropagation();
        event.preventDefault();
        track(event);
      };
      const onUp = (event: PointerEvent) => {
        if (event.timeStamp < createdAt) return;
        track(event);
        finish();
      };
      // O clique que acompanha o soltar também não chega ao grid.
      const onClickCapture = (event: MouseEvent) => {
        event.stopPropagation();
        event.preventDefault();
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        announce(`Arraste da coluna ${label} cancelado.`);
        end();
      };
      // No toque, a página não rola enquanto a coluna é arrastada.
      const onTouchMove = (event: TouchEvent) => event.preventDefault();

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerdown", onDownCapture, true);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("click", onClickCapture, true);
      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("touchmove", onTouchMove, { passive: false });
      drag.cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerdown", onDownCapture, true);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("touchmove", onTouchMove);
        // O clique do soltar ainda vem depois do pointerup: tira o filtro logo depois.
        setTimeout(() => window.removeEventListener("click", onClickCapture, true), 0);
      };
      dragRef.current = drag;

      setDragging(true);
      document.documentElement.style.cursor = "grabbing";
      announce(`Arrastando a coluna ${label}. Clique ou solte no novo lugar, ou tecle Esc para cancelar.`);

      // A cada quadro: rola o grid na horizontal perto das bordas e reposiciona.
      const tick = () => {
        if (dragRef.current !== drag) return;
        // O grid saiu da tela (navegou para outra página): encerra sem mover.
        if (drag.grid && !drag.grid.isConnected) {
          end();
          return;
        }
        if (drag.moved && drag.grid) {
          const box = drag.grid.getBoundingClientRect();
          let step = 0;
          if (drag.x < box.left + EDGE_PX) {
            step = -Math.ceil(((box.left + EDGE_PX - drag.x) / EDGE_PX) * MAX_SCROLL_STEP_PX);
          } else if (drag.x > box.right - EDGE_PX) {
            step = Math.ceil(((drag.x - (box.right - EDGE_PX)) / EDGE_PX) * MAX_SCROLL_STEP_PX);
          }
          if (step !== 0) drag.grid.scrollLeft += step;
          updateOverlay();
        }
        drag.frame = requestAnimationFrame(tick);
      };
      drag.frame = requestAnimationFrame(tick);
    },
    [column, end, finish, label, updateOverlay],
  );

  return { dragging, start };
}
