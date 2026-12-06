"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import type { UniqueIdentifier } from "@dnd-kit/core";
import {
  CalendarClock,
  ChevronDown,
  Circle,
  CircleCheck,
  ListChecks,
  Lock,
  UserRound,
} from "lucide-react";
import {
  Kanban,
  KanbanBoard,
  KanbanColumn,
  KanbanItem,
  KanbanOverlay,
} from "@/components/ui/kanban";
import { PriorityBadge } from "@/components/panorama/status";
import { daysUntil, deadlineLabel, formatDate } from "@/lib/panorama/format";
import { isStepLate, nextStep } from "@/lib/panorama/steps";
import {
  effectiveActionStatus,
  storedActionStatus,
} from "@/lib/panorama/action-status";
import {
  ACTION_STATUS_META,
  type Action,
  type ActionStatus,
  type Area,
  type Process,
} from "@/lib/panorama/types";
import { cn } from "@/lib/utils";
import { formatResponsibles } from "@/lib/panorama/responsibles";

/**
 * Ordem das colunas: o fluxo natural de uma ação, com atrasadas antes do fim.
 * "Atrasada" vem do prazo vencido: a coluna só recebe cartões pelo status exibido
 * e não aceita que se solte nada nela (dela, dá para arrastar para as outras).
 */
const BOARD_COLUMNS: ActionStatus[] = [
  "pendente",
  "em-andamento",
  "atrasada",
  "concluida",
];

/** Coluna que só exibe: "Atrasada" não é um status que se escolhe. */
const READ_ONLY_COLUMN: ActionStatus = "atrasada";

type Columns = Record<UniqueIdentifier, Action[]>;

/** Prazo mais próximo primeiro; sem prazo no fim. */
function byDueDate(a: Action, b: Action) {
  return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
}

function groupByStatus(actions: Action[], today: string): Columns {
  const columns: Columns = {};
  for (const status of BOARD_COLUMNS) columns[status] = [];
  for (const action of [...actions].sort(byDueDate)) {
    columns[effectiveActionStatus(action, today)]?.push(action);
  }
  return columns;
}

function findColumn(columns: Columns, id: UniqueIdentifier) {
  return BOARD_COLUMNS.find((status) =>
    columns[status]?.some((action) => action.id === id),
  );
}

/**
 * Plano de Ação em quadro: uma coluna por status. Arrastar um cartão para
 * outra coluna muda o status (as regras ficam com quem chama, em `onMove`).
 * Visão opcional: a grade continua disponível.
 */
export function ActionKanban({
  actions,
  today,
  areaById,
  processById,
  canMove,
  onMove,
  onOpenAction,
  columnMaxHeight,
  className,
}: {
  actions: Action[];
  today: string;
  areaById: Map<string, Area>;
  processById: Map<string, Process>;
  /** Pode arrastar este cartão (perfil e nível de acesso ao processo). */
  canMove: (action: Action) => boolean;
  /** Pedido de troca de status ao soltar em outra coluna. */
  onMove: (action: Action, status: ActionStatus) => void;
  onOpenAction: (action: Action) => void;
  /**
   * Altura máxima das colunas (px), calculada pela página com o espaço que
   * sobra na janela: o quadro cabe na tela e só as colunas rolam.
   */
  columnMaxHeight?: number;
  className?: string;
}) {
  const grouped = useMemo(() => groupByStatus(actions, today), [actions, today]);
  const actionById = useMemo(
    () => new Map(actions.map((action) => [action.id, action])),
    [actions],
  );
  /** Posição dos cartões só durante o arraste; fora dele vale o status salvo. */
  const [draft, setDraft] = useState<Columns | null>(null);
  const draggingRef = useRef(false);
  /** Arraste em curso: a coluna "Atrasada" avisa que não recebe cartões. */
  const [dragging, setDragging] = useState(false);
  const columns = draft ?? grouped;
  // Dica de "arrastar para cá" só para quem consegue mover algum cartão.
  const canMoveAny = useMemo(() => actions.some(canMove), [actions, canMove]);

  const handleValueChange = useCallback(
    (next: Columns) => {
      // Ao cancelar/soltar, o componente devolve o valor de antes: só vale no arraste.
      if (!draggingRef.current) return;
      // Nenhum cartão entra em "Atrasada" pelo arraste (só os que já são de lá).
      const lateIds = new Set(grouped[READ_ONLY_COLUMN]?.map((action) => action.id));
      if (next[READ_ONLY_COLUMN]?.some((action) => !lateIds.has(action.id))) return;
      setDraft(next);
    },
    [grouped],
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const visibleColumns = useVisibleColumns(rootRef);

  /** Celular/tablet: leva a coluna tocada no seletor para o início da faixa. */
  const scrollToColumn = useCallback((status: ActionStatus) => {
    const root = rootRef.current;
    const board = root?.querySelector<HTMLElement>("[data-board-scroller]");
    const column = root?.querySelector<HTMLElement>(`[data-column="${status}"]`);
    if (!board || !column) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    board.scrollTo({
      left: column.offsetLeft - board.offsetLeft - parseFloat(getComputedStyle(board).paddingLeft),
      behavior: reduce ? "auto" : "smooth",
    });
  }, []);

  return (
    <div ref={rootRef} className={cn("flex min-w-0 flex-col", className)}>
    <ColumnPager
      columns={BOARD_COLUMNS.map((status) => ({
        status,
        count: (columns[status] ?? []).length,
      }))}
      visible={visibleColumns}
      onSelect={scrollToColumn}
    />
    <Kanban
      value={columns}
      onValueChange={handleValueChange}
      getItemValue={(action) => action.id}
      getColumnLabel={(column) =>
        ACTION_STATUS_META[column as ActionStatus]?.label ?? String(column)
      }
      getItemLabel={(action) => `${action.id} · ${action.action || action.problem}`}
      // A ordem dentro da coluna é sempre por prazo: soltar só muda o status.
      onMove={() => {}}
      onDragStart={() => {
        draggingRef.current = true;
        setDragging(true);
      }}
      onDragCancel={() => {
        draggingRef.current = false;
        setDragging(false);
        setDraft(null);
      }}
      onDragEnd={(event) => {
        draggingRef.current = false;
        setDragging(false);
        const action = actionById.get(String(event.active.id));
        const target = draft ? findColumn(draft, event.active.id) : undefined;
        setDraft(null);
        if (
          action &&
          target &&
          target !== READ_ONLY_COLUMN &&
          target !== effectiveActionStatus(action, today)
        ) {
          onMove(action, target);
        }
      }}
    >
      <KanbanBoard
        aria-label="Quadro do Plano de Ação por status"
        data-board-scroller=""
        className={cn(
          // Celular/tablet: faixa que rola de lado, com encaixe por coluna; o
          // seletor acima diz onde se está. Desktop: as 4 colunas lado a lado.
          "items-start gap-3 overflow-x-auto p-3 max-lg:snap-x max-lg:snap-mandatory max-lg:scroll-px-3 max-lg:pt-1 max-lg:[scrollbar-width:none] max-lg:[&::-webkit-scrollbar]:hidden",
        )}
      >
        {BOARD_COLUMNS.map((status) => {
          const items = columns[status] ?? [];
          const meta = ACTION_STATUS_META[status];
          const readOnly = status === READ_ONLY_COLUMN;
          return (
            <KanbanColumn
              key={status}
              value={status}
              data-column={status}
              className={cn(
                // Celular: uma coluna e a borda da próxima (convite a deslizar).
                // Tablet: duas inteiras. Desktop: as quatro dividem a largura.
                "flex size-auto w-[calc(100%-2.5rem)] shrink-0 snap-start flex-col gap-0 rounded-xl border-0 bg-muted/60 p-0 ring-1 ring-foreground/8 transition-opacity duration-150 ease-out sm:w-[calc(50%-0.375rem)] lg:w-auto lg:min-w-0 lg:flex-1 dark:bg-muted/45",
                // Abaixo de lg a coluna cabe entre o cabeçalho fixo (3.5rem + 1px)
                // e a barra do rodapé, com o seletor (4rem) e as margens do quadro
                // e da página (2.5rem): rolando até o fim, seletor e coluna enchem a tela.
                "max-lg:max-h-[calc(100dvh-var(--bottom-nav-height)-3.5rem-1px-6.5rem)]",
                columnMaxHeight
                  ? "lg:max-h-(--column-max-h)"
                  : "lg:max-h-[min(70vh,720px)]",
                readOnly && dragging && "opacity-60",
              )}
              style={
                columnMaxHeight
                  ? ({ "--column-max-h": `${columnMaxHeight}px` } as CSSProperties)
                  : undefined
              }
            >
              <div className="flex flex-wrap items-center gap-x-2 px-3 pt-3 pb-2">
                <span
                  aria-hidden="true"
                  className="size-2 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                <h3 className="text-sm font-semibold">{meta.label}</h3>
                <span className="ml-auto rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted-foreground tabular-nums ring-1 ring-foreground/8">
                  {items.length}
                </span>
                {readOnly ? (
                  <p className="w-full text-xs leading-snug text-muted-foreground">
                    {dragging
                      ? "Não recebe cartões: vem do prazo vencido."
                      : "Pelo prazo vencido. O status salvo aparece em cada cartão."}
                  </p>
                ) : null}
              </div>
              <ColumnCards
                items={items}
                empty={
                  readOnly
                    ? "Nenhuma ação com prazo vencido"
                    : canMoveAny
                      ? "Arraste ações para cá"
                      : "Nenhuma ação"
                }
                renderItem={(action) => {
                  const movable = canMove(action);
                  return (
                    <KanbanItem
                      key={action.id}
                      value={action.id}
                      // Sem permissão: não arrasta, mas abre ao clicar.
                      asHandle={movable}
                      onClick={() => onOpenAction(action)}
                      // touch-manipulation: o toque longo arrasta, o curto rola a coluna.
                      className="touch-manipulation rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0 data-dragging:opacity-40"
                    >
                      <ActionKanbanCard
                        action={action}
                        today={today}
                        area={areaById.get(action.areaId)}
                        process={processById.get(action.processId)}
                        movable={movable}
                        onOpen={() => onOpenAction(action)}
                      />
                    </KanbanItem>
                  );
                }}
              />
            </KanbanColumn>
          );
        })}
      </KanbanBoard>
      <KanbanOverlay>
        {({ value, variant }) => {
          const action = actionById.get(String(value));
          if (variant !== "item" || !action) return null;
          return (
            <ActionKanbanCard
              action={action}
              today={today}
              area={areaById.get(action.areaId)}
              process={processById.get(action.processId)}
              movable
              lifted
            />
          );
        }}
      </KanbanOverlay>
    </Kanban>
    </div>
  );
}

/**
 * Colunas visíveis na faixa (celular/tablet). Observa as colunas dentro da
 * área que rola de lado; no desktop todas cabem e o seletor fica oculto.
 */
function useVisibleColumns(rootRef: RefObject<HTMLDivElement | null>) {
  const [visible, setVisible] = useState<ActionStatus[]>([BOARD_COLUMNS[0]]);

  useEffect(() => {
    const root = rootRef.current;
    const board = root?.querySelector<HTMLElement>("[data-board-scroller]");
    if (!board) return;
    const shown = new Set<ActionStatus>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const status = (entry.target as HTMLElement).dataset.column as ActionStatus;
          if (entry.isIntersecting) shown.add(status);
          else shown.delete(status);
        }
        const next = BOARD_COLUMNS.filter((status) => shown.has(status));
        if (next.length > 0) setVisible(next);
      },
      // Conta só a coluna que está de fato na faixa, não a borda da vizinha.
      { root: board, threshold: 0.6 },
    );
    board
      .querySelectorAll<HTMLElement>("[data-column]")
      .forEach((column) => observer.observe(column));
    return () => observer.disconnect();
  }, [rootRef]);

  return visible;
}

/**
 * Seletor de colunas do quadro abaixo de lg: as quatro com a contagem,
 * marcando as que estão na tela. Tocar leva até a coluna; deslizar o quadro
 * atualiza a marca. No desktop, as colunas já estão todas à vista.
 */
function ColumnPager({
  columns,
  visible,
  onSelect,
}: {
  columns: { status: ActionStatus; count: number }[];
  visible: ActionStatus[];
  onSelect: (status: ActionStatus) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Ir para a coluna"
      className="flex gap-1 px-2 pt-3 pb-2 max-[360px]:gap-0 max-[360px]:px-1.5 lg:hidden"
    >
      {columns.map(({ status, count }) => {
        const meta = ACTION_STATUS_META[status];
        const current = visible.includes(status);
        return (
          <button
            key={status}
            type="button"
            aria-current={current ? "true" : undefined}
            aria-label={`${meta.label}: ${count} ${count === 1 ? "ação" : "ações"}`}
            onClick={() => onSelect(status)}
            className={cn(
              "flex h-11 min-w-0 flex-auto flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 max-[360px]:px-0.5 outline-none transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring/60",
              current
                ? "bg-muted text-foreground ring-1 ring-foreground/10"
                : "text-muted-foreground active:bg-muted/60",
            )}
          >
            <span className="flex items-center gap-1.5 text-sm leading-none font-semibold tabular-nums">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: meta.color }}
              />
              {count}
            </span>
            <span className="max-w-full truncate text-[11px] leading-tight">
              {PAGER_LABELS[status]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Rótulos curtos do seletor (os quatro cabem numa tela de 320px). */
const PAGER_LABELS: Record<ActionStatus, string> = {
  pendente: "Pendente",
  "em-andamento": "Andamento",
  atrasada: "Atrasada",
  concluida: "Concluída",
};



/** Cartões renderizados por vez em cada coluna (o resto entra ao rolar). */
const CARDS_PER_PAGE = 20;

/**
 * Lista de uma coluna com renderização progressiva ("rolagem infinita"): os
 * dados já estão todos no cliente, então em vez de paginar a consulta, monta
 * 20 cartões e acrescenta mais 20 quando o fim da lista entra na área visível
 * da coluna. Colunas grandes deixam de montar centenas de cartões de uma vez.
 */
function ColumnCards({
  items,
  empty,
  renderItem,
}: {
  items: Action[];
  empty: string;
  renderItem: (action: Action) => ReactNode;
}) {
  const [limit, setLimit] = useState(CARDS_PER_PAGE);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const shown = Math.min(limit, items.length);
  const hasMore = shown < items.length;

  useEffect(() => {
    const root = scrollRef.current;
    const sentinel = sentinelRef.current;
    if (!hasMore || !root || !sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((value) => value + CARDS_PER_PAGE);
        }
      },
      // Começa a montar um pouco antes do fim, para a rolagem não "bater".
      { root, rootMargin: "0px 0px 400px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, shown]);

  return (
    <div
      ref={scrollRef}
      // Celular: sem overscroll-contain, chegar ao topo da coluna devolve a
      // rolagem à página (senão o dedo fica "preso" no quadro).
      className="flex min-h-24 flex-col gap-2 overflow-y-auto px-2 pb-2 lg:overscroll-contain"
    >
      {items.length === 0 ? (
        <p className="m-1 flex flex-1 items-center justify-center rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
          {empty}
        </p>
      ) : null}
      {items.slice(0, shown).map(renderItem)}
      {hasMore ? (
        <div
          ref={sentinelRef}
          className="py-2 text-center text-xs text-muted-foreground tabular-nums"
        >
          Mostrando {shown} de {items.length}
        </div>
      ) : null}
      {/* Celular: o último cartão sobe acima do botão "Nova ação". */}
      {items.length > 2 ? (
        <div aria-hidden="true" className="h-14 shrink-0 lg:hidden" />
      ) : null}
    </div>
  );
}

/**
 * Etapas no cartão: "2 de 4 etapas" abre a lista com o que já foi feito (✓) e
 * o que falta (○, com prazo; vermelho se venceu). O botão não inicia arraste
 * nem abre o formulário.
 */
function CardSteps({
  action,
  today,
  done,
  nextLate,
  lifted,
}: {
  action: Action;
  today: string;
  done: number;
  nextLate: boolean;
  lifted: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const total = action.steps.length;
  const all = done === total;
  const show = expanded && !lifted;

  return (
    <div className="-mx-1 grid gap-1">
      <button
        type="button"
        aria-expanded={show}
        aria-controls={listId}
        // O cartão inteiro é a alça de arraste: o toque aqui não pode iniciar.
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          setExpanded((value) => !value);
        }}
        className={cn(
          "flex min-h-7 w-full cursor-pointer items-center gap-1.5 rounded-md px-1 text-left text-xs tabular-nums outline-none transition-colors duration-150 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 max-lg:min-h-9",
          nextLate ? "font-semibold text-destructive" : "text-muted-foreground",
        )}
      >
        <ListChecks aria-hidden="true" className="size-3.5 shrink-0" />
        <span>
          <span className={cn("font-semibold", !nextLate && "text-foreground")}>
            {done}
          </span>{" "}
          de {total} etapas{all ? " concluídas" : ""}
        </span>
        {/* Uma marca por etapa: o que já foi e o que falta, num relance. */}
        <span aria-hidden="true" className="ml-auto flex items-center gap-0.5">
          {action.steps.slice(0, 12).map((step) => (
            <span
              key={step.id}
              className={cn(
                "size-1.5 rounded-full",
                step.done
                  ? "bg-success"
                  : isStepLate(step, today)
                    ? "bg-destructive"
                    : "bg-foreground/20",
              )}
            />
          ))}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 transition-transform duration-150 ease-out",
            show && "rotate-180",
          )}
        />
      </button>

      {show ? (
        <ol
          id={listId}
          aria-label={`Etapas da ação ${action.id}`}
          className="grid gap-0.5 rounded-md bg-muted/50 p-1.5"
        >
          {action.steps.map((step) => {
            const late = isStepLate(step, today);
            return (
              <li key={step.id} className="flex items-start gap-1.5 text-xs leading-snug">
                {step.done ? (
                  <CircleCheck
                    aria-hidden="true"
                    className="mt-px size-3.5 shrink-0 text-success"
                  />
                ) : (
                  <Circle
                    aria-hidden="true"
                    className={cn(
                      "mt-px size-3.5 shrink-0",
                      late ? "text-destructive" : "text-muted-foreground",
                    )}
                  />
                )}
                <span
                  className={cn(
                    "min-w-0 flex-1 [overflow-wrap:anywhere]",
                    step.done && "text-muted-foreground line-through",
                  )}
                >
                  <span className="sr-only">
                    {step.done ? "Concluída: " : late ? "Atrasada: " : "Em aberto: "}
                  </span>
                  {step.title.trim() || "Etapa sem nome"}
                </span>
                {!step.done && step.dueDate ? (
                  <span
                    className={cn(
                      "shrink-0 tabular-nums",
                      late ? "font-semibold text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {late
                      ? deadlineLabel(daysUntil(step.dueDate, today))
                      : formatDate(step.dueDate)}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}

function ActionKanbanCard({
  action,
  today,
  area,
  process,
  movable,
  lifted = false,
  onOpen,
}: {
  action: Action;
  today: string;
  area?: Area;
  process?: Process;
  movable: boolean;
  /** Cópia que acompanha o ponteiro durante o arraste. */
  lifted?: boolean;
  onOpen?: () => void;
}) {
  const open = action.status !== "concluida";
  const days = action.dueDate ? daysUntil(action.dueDate, today) : null;
  const late = open && days !== null && days < 0;
  const next = nextStep(action.steps);
  const nextLate = next ? isStepLate(next, today) : false;
  const stepsDone = action.steps.filter((step) => step.done).length;
  const shown = effectiveActionStatus(action, today);
  // Em "Atrasada", o status salvo some da coluna: mostra no cartão.
  const stored = shown === "atrasada" ? storedActionStatus(action.status) : null;

  return (
    <article
      className={cn(
        "group/card flex flex-col gap-2 rounded-lg bg-card p-3 text-left ring-1 ring-foreground/10 transition-[box-shadow,transform] duration-150 ease-out",
        "shadow-[0_1px_2px_0_rgb(0_0_0/0.05)] dark:shadow-none",
        movable ? "cursor-grab" : "cursor-pointer",
        "hover:ring-foreground/20",
        lifted &&
          "rotate-[1.5deg] cursor-grabbing shadow-xl ring-primary/40 dark:shadow-[0_12px_32px_-8px_rgb(0_0_0/0.6)]",
      )}
    >
      <div className="flex items-center gap-1.5">
        {onOpen ? (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
            className="rounded text-xs font-bold text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {action.id}
          </button>
        ) : (
          <span className="text-xs font-bold text-primary">{action.id}</span>
        )}
        {movable ? null : (
          <Lock
            role="img"
            aria-label="Somente visualização"
            className="size-3 shrink-0 text-muted-foreground"
          />
        )}
        <PriorityBadge priority={action.priority} className="ml-auto" />
      </div>

      <p className="line-clamp-3 text-sm leading-snug font-semibold break-words">
        {action.action || action.problem}
      </p>
      {/* Área pelo ponto colorido (eixo) + nome: lê sem depender só da cor. */}
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: area?.color ?? "var(--muted-foreground)" }}
        />
        <span className="truncate">
          {[area?.name, process?.name].filter(Boolean).join(" › ")}
        </span>
      </p>

      <div className="flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <span
            className={cn(
              "block h-full rounded-full",
              ACTION_STATUS_META[shown].barClass,
            )}
            style={{ width: `${action.progress}%` }}
          />
        </span>
        <span className="text-xs font-semibold tabular-nums">{action.progress}%</span>
      </div>
      {stored ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: ACTION_STATUS_META[stored].color }}
          />
          Status salvo:{" "}
          <span className="font-semibold text-foreground">
            {ACTION_STATUS_META[stored].label}
          </span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="flex min-w-0 max-w-full items-center gap-1">
          <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="truncate">{formatResponsibles(action.responsibles)}</span>
        </span>
        {days !== null ? (
          <span
            className={cn(
              "flex items-center gap-1 whitespace-nowrap",
              late && "font-semibold text-destructive",
            )}
          >
            <CalendarClock aria-hidden="true" className="size-3.5 shrink-0" />
            {open && days <= 7 ? deadlineLabel(days) : formatDate(action.dueDate)}
          </span>
        ) : null}
      </div>

      {action.steps.length > 0 ? (
        <CardSteps
          action={action}
          today={today}
          done={stepsDone}
          nextLate={nextLate}
          lifted={lifted}
        />
      ) : null}
    </article>
  );
}
