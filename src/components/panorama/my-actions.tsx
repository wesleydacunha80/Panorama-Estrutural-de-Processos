"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tabs } from "@base-ui/react/tabs";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Circle, CircleCheck, Hourglass, PartyPopper, Sunrise } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useCurrentSession } from "@/components/session-gate";
import { ActionDialog } from "@/components/panorama/action-dialog";
import {
  PlanLoadError,
  usePanoramaLoadState,
} from "@/components/panorama/plano/plan-states";
import { usePanorama } from "@/lib/panorama/store";
import {
  daysUntil,
  deadlineLabel,
  formatDate,
  formatShortDate,
  pluralize,
  todayISO,
} from "@/lib/panorama/format";
import {
  collectMyItems,
  groupMyItems,
  type MyItem,
  type MyItemTab,
} from "@/lib/panorama/my-actions";
import type { Action } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";

const TABS: { value: MyItemTab; label: string }[] = [
  { value: "proximas", label: "Próximas" },
  { value: "atrasadas", label: "Atrasadas" },
  { value: "concluidas", label: "Concluídas" },
];

const EMPTY: Record<MyItemTab, { icon: LucideIcon; title: string; text: string }> = {
  proximas: {
    icon: Sunrise,
    title: "Nada pela frente",
    text: "Nenhuma ação ou etapa em aberto está com você.",
  },
  atrasadas: {
    icon: Hourglass,
    title: "Nada atrasado",
    text: "Tudo o que está com você continua dentro do prazo.",
  },
  concluidas: {
    icon: PartyPopper,
    title: "Nenhuma conclusão ainda",
    text: "As ações e etapas que você concluir aparecem aqui.",
  },
};

function greeting(hour: number) {
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** "Sexta-feira, 4 de dezembro". */
function longToday(date: Date) {
  const text = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function dueInfo(item: MyItem, today: string) {
  if (!item.dueDate) return { label: "Sem prazo", title: "Sem prazo", tone: "muted" as const };
  const days = daysUntil(item.dueDate, today);
  const title = `${formatDate(item.dueDate)}${item.done ? "" : ` · ${deadlineLabel(days)}`}`;
  const label =
    days === 0
      ? "Hoje"
      : days === 1
        ? "Amanhã"
        : days === -1
          ? "Ontem"
          : formatShortDate(item.dueDate, today);
  if (item.done) return { label, title, tone: "muted" as const };
  if (item.overdue) return { label, title, tone: "late" as const };
  if (days === 0) return { label, title, tone: "today" as const };
  return { label, title, tone: "muted" as const };
}

export function MyActionsScreen() {
  const session = useCurrentSession();
  const { actions, processes, updateAction, permissions, canEditProcess } =
    usePanorama();
  const loadState = usePanoramaLoadState();
  const { toast } = useToast();

  const [now] = useState(() => new Date());
  const today = todayISO();
  const userName = session.user.name ?? "";
  const firstName = userName.trim().split(/\s+/)[0] ?? "";

  const items = useMemo(
    () => collectMyItems(actions, userName, today),
    [actions, userName, today],
  );
  const groups = useMemo(() => groupMyItems(items), [items]);

  const processNameById = useMemo(
    () => new Map(processes.map((process) => [process.id, process.name])),
    [processes],
  );

  const [tab, setTab] = useState<MyItemTab>("proximas");
  const [dialogAction, setDialogAction] = useState<Action | null>(null);

  // Ações atuais por id: o formulário abre sempre com a versão mais recente.
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  }, [actions]);
  const openAction = useCallback((action: Action) => {
    setDialogAction(actionsRef.current.find((item) => item.id === action.id) ?? action);
  }, []);

  const canToggleStep = useCallback(
    (action: Action) => permissions.action.update && canEditProcess(action.processId),
    [permissions.action.update, canEditProcess],
  );

  // Mesma gravação do formulário: a ação inteira, com o % e o status
  // recalculados pelas etapas no store (`applySteps`). O servidor revalida.
  const setStepDone = useCallback(
    (actionId: string, stepId: string, done: boolean) => {
      const current = actionsRef.current.find((item) => item.id === actionId);
      if (!current) return;
      // `id`/`createdAt` extras são iguais aos salvos (o store só mescla).
      updateAction(current.id, {
        ...current,
        steps: current.steps.map((step) =>
          step.id === stepId ? { ...step, done } : step,
        ),
      });
    },
    [updateAction],
  );

  const toggleStep = useCallback(
    (item: MyItem) => {
      if (!item.step) return;
      const done = !item.step.done;
      const { id: actionId } = item.action;
      const stepId = item.step.id;
      setStepDone(actionId, stepId, done);
      toast({
        type: "success",
        title: done ? "Etapa concluída" : "Etapa reaberta",
        description: item.title,
        action: {
          label: "Desfazer",
          onClick: () => setStepDone(actionId, stepId, !done),
        },
      });
    },
    [setStepDone, toast],
  );

  if (loadState.state !== "ready") {
    if (loadState.state === "loading") return <MyActionsSkeleton />;
    return (
      <PlanLoadError
        retrying={loadState.state === "retrying"}
        onRetry={loadState.retry}
      />
    );
  }

  const doneCount = groups.concluidas.length;
  const lateCount = groups.atrasadas.length;
  const openCount = groups.proximas.length + lateCount;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">
            {longToday(now)}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
            {greeting(now.getHours())}
            {firstName ? `, ${firstName}` : ""}
          </h1>
        </div>
        <ul
          aria-label="Resumo"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"
        >
          <li className="flex items-center gap-1.5">
            <Circle aria-hidden="true" className="size-4" />
            <span className="font-semibold text-foreground tabular-nums">{openCount}</span>
            em aberto
          </li>
          {lateCount > 0 ? (
            <li className="flex items-center gap-1.5">
              <Hourglass aria-hidden="true" className="size-4 text-destructive" />
              <span className="font-semibold text-destructive tabular-nums">{lateCount}</span>
              {pluralize(lateCount, "atrasada", "atrasadas")}
            </li>
          ) : null}
          <li className="flex items-center gap-1.5">
            <CircleCheck aria-hidden="true" className="size-4 text-success" />
            <span className="font-semibold text-foreground tabular-nums">{doneCount}</span>
            {pluralize(doneCount, "concluída", "concluídas")}
          </li>
        </ul>
      </header>

      <Tabs.Root
        value={tab}
        onValueChange={(value) => setTab(value as MyItemTab)}
        className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10"
      >
        <div className="flex flex-col gap-3 border-b px-4 pt-4 pb-3 sm:px-5">
          <h2 className="text-lg font-semibold tracking-tight">Minhas tarefas</h2>
          <Tabs.List className="-mx-1 flex flex-wrap gap-1" aria-label="Situação">
            {TABS.map(({ value, label }) => {
              const count = groups[value].length;
              const late = value === "atrasadas" && count > 0;
              return (
                <Tabs.Tab
                  key={value}
                  value={value}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground outline-none select-none",
                    "transition-colors duration-150 ease-(--ease-out) hover:bg-muted hover:text-foreground",
                    "focus-visible:ring-3 focus-visible:ring-ring/50",
                    "data-active:bg-primary/10 data-active:text-primary",
                    "pointer-coarse:h-11 pointer-coarse:px-3",
                  )}
                >
                  {label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums",
                      late ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {count}
                  </span>
                </Tabs.Tab>
              );
            })}
          </Tabs.List>
        </div>

        {TABS.map(({ value }) => (
          <Tabs.Panel key={value} value={value} className="outline-none">
            {groups[value].length === 0 ? (
              <EmptyTab tab={value} noItems={items.length === 0} userName={userName} />
            ) : (
              <MyItemList
                items={groups[value]}
                today={today}
                processNameById={processNameById}
                canToggleStep={canToggleStep}
                onToggleStep={toggleStep}
                onOpen={openAction}
              />
            )}
          </Tabs.Panel>
        ))}
      </Tabs.Root>

      <ActionDialog
        open={dialogAction !== null}
        onOpenChange={(open) => {
          if (!open) setDialogAction(null);
        }}
        action={dialogAction}
        onRequestReopen={(action) => {
          if (action) openAction(action);
        }}
      />
    </div>
  );
}

function EmptyTab({
  tab,
  noItems,
  userName,
}: {
  tab: MyItemTab;
  noItems: boolean;
  userName: string;
}) {
  const { icon: Icon, title, text } = EMPTY[tab];
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-14 text-center">
      <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
      <p className="text-base font-semibold">{title}</p>
      <p className="max-w-md text-sm text-pretty text-muted-foreground">
        {noItems
          ? `Aqui aparecem as ações e etapas em que o responsável é “${userName}”. Confira se o nome nas ações está escrito igual ao da sua conta.`
          : text}
      </p>
    </div>
  );
}

function MyItemList({
  items,
  today,
  processNameById,
  canToggleStep,
  onToggleStep,
  onOpen,
}: {
  items: MyItem[];
  today: string;
  processNameById: Map<string, string>;
  canToggleStep: (action: Action) => boolean;
  onToggleStep: (item: MyItem) => void;
  onOpen: (action: Action) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual, como no data-grid.
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 64,
    overscan: 8,
    getItemKey: (index) => items[index].key,
  });

  return (
    <div
      ref={scrollRef}
      className="max-h-[min(40rem,calc(100dvh-20rem-var(--bottom-nav-height,0px)))] min-h-48 overflow-y-auto overscroll-contain"
    >
      <ul
        className="relative"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((row) => {
          const item = items[row.index];
          return (
            <li
              key={row.key}
              data-index={row.index}
              ref={virtualizer.measureElement}
              className="absolute inset-x-0 top-0"
              style={{ transform: `translateY(${row.start}px)` }}
            >
              <MyItemRow
                item={item}
                today={today}
                processName={processNameById.get(item.action.processId) ?? ""}
                canToggle={item.kind === "step" && canToggleStep(item.action)}
                onToggleStep={onToggleStep}
                onOpen={onOpen}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const MyItemRow = memo(function MyItemRow({
  item,
  today,
  processName,
  canToggle,
  onToggleStep,
  onOpen,
}: {
  item: MyItem;
  today: string;
  processName: string;
  canToggle: boolean;
  onToggleStep: (item: MyItem) => void;
  onOpen: (action: Action) => void;
}) {
  const due = dueInfo(item, today);
  const context =
    item.kind === "step"
      ? ["Etapa", item.action.action, processName]
      : ["Ação", processName];
  const StateIcon = item.done ? CircleCheck : Circle;
  const iconClass = cn(
    "size-5",
    item.done ? "text-success" : "text-muted-foreground",
  );

  return (
    <div className="group/row flex items-center gap-1 border-b px-2 transition-colors duration-150 ease-(--ease-out) hover:bg-muted/60 sm:px-3">
      {canToggle ? (
        <button
          type="button"
          onClick={() => onToggleStep(item)}
          aria-label={item.done ? `Reabrir etapa: ${item.title}` : `Concluir etapa: ${item.title}`}
          title={item.done ? "Reabrir etapa" : "Concluir etapa"}
          className="grid size-8 shrink-0 place-items-center rounded-lg outline-none select-none hover:bg-success/10 focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:size-11 [&:hover>svg]:text-success"
        >
          <StateIcon aria-hidden="true" className={cn(iconClass, "transition-colors duration-150 ease-(--ease-out)")} />
        </button>
      ) : (
        <span className="grid size-8 shrink-0 place-items-center pointer-coarse:size-11">
          <StateIcon
            aria-label={item.done ? "Concluída" : "Em aberto"}
            role="img"
            className={iconClass}
          />
        </span>
      )}
      <button
        type="button"
        onClick={() => onOpen(item.action)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2.5 pr-2 pl-1 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-sm font-medium",
              item.done && "text-muted-foreground",
            )}
          >
            {item.title || "Sem título"}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {context.filter(Boolean).join(" · ")}
          </span>
        </span>
        <span
          title={due.title}
          className={cn(
            "shrink-0 text-xs font-medium tabular-nums",
            due.tone === "late" && "text-destructive",
            due.tone === "today" && "font-semibold text-primary",
            due.tone === "muted" && "text-muted-foreground",
          )}
        >
          {due.label}
        </span>
      </button>
    </div>
  );
});

function MyActionsSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">Carregando suas ações…</span>
      <div aria-hidden="true" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-8 w-60" />
          </div>
          <Skeleton className="h-5 w-64" />
        </div>
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <div className="flex flex-col gap-3 border-b px-4 pt-4 pb-3 sm:px-5">
            <Skeleton className="h-6 w-36" />
            <div className="flex gap-1">
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-8 w-28" />
            </div>
          </div>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="flex items-center gap-3 border-b px-4 py-3">
              <Skeleton className="size-5 rounded-full" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="h-4 w-12" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
