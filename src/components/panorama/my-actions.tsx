"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  Hourglass,
  List,
  Plus,
  RotateCw,
  Search,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useCurrentSession } from "@/components/session-gate";
import { ActionDialog } from "@/components/panorama/action-dialog";
import {
  PlanLoadError,
  usePanoramaLoadState,
} from "@/components/panorama/plano/plan-states";
import { AgendaCalendar } from "@/components/panorama/my-tasks/agenda-calendar";
import { AgendaList } from "@/components/panorama/my-tasks/agenda-list";
import { KIND_META, type AgendaHandlers } from "@/components/panorama/my-tasks/agenda-row";
import { NewTaskDialog } from "@/components/panorama/my-tasks/new-task-dialog";
import { ANY_PERIOD, PeriodFilter, type Period } from "@/components/panorama/my-tasks/period-filter";
import { usePersonalTasks } from "@/components/panorama/my-tasks/use-personal-tasks";
import { usePanorama } from "@/lib/panorama/store";
import { pluralize, todayISO } from "@/lib/panorama/format";
import {
  AGENDA_KINDS,
  buildAgendaItems,
  DONE_WINDOW_DAYS,
  filterAgenda,
  groupAgenda,
  matchesStatus,
  withinDoneWindow,
  type AgendaItem,
  type AgendaKind,
  type AgendaStatus,
} from "@/lib/panorama/agenda";
import type { PersonalTask, PersonalTaskUpdate } from "@/lib/panorama/personal-tasks";
import type { Action, ActionInput } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";

type View = "lista" | "calendario";
const VIEWS: { value: View; label: string; icon: LucideIcon }[] = [
  { value: "lista", label: "Lista", icon: List },
  { value: "calendario", label: "Calendário", icon: CalendarDays },
];
const PREFS_KEY = "panorama.minhas-tarefas.prefs";
/** "Fazer até" já vem preenchido com uma semana à frente. */
const DEFAULT_DUE_DAYS = 7;

/** AAAA-MM-DD somado de `days` dias (data local). */
function addDaysISO(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

type Prefs = { view: View; kinds: AgendaKind[] };
const DEFAULT_PREFS: Prefs = { view: "lista", kinds: AGENDA_KINDS };

function readPrefs(): Prefs {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    const view = VIEWS.some((item) => item.value === saved?.view) ? (saved!.view as View) : "lista";
    const kinds = Array.isArray(saved?.kinds)
      ? AGENDA_KINDS.filter((kind) => saved.kinds!.includes(kind))
      : AGENDA_KINDS;
    return { view, kinds: kinds.length ? kinds : AGENDA_KINDS };
  } catch {
    return DEFAULT_PREFS;
  }
}

function greeting(hour: number) {
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

/** "Sexta-feira, 4 de dezembro". */
function longToday(date: Date) {
  const text = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Entrada do formulário a partir da ação salva, com status e % escolhidos. */
function actionInput(action: Action, status: Action["status"], progress: number): ActionInput {
  return {
    processId: action.processId,
    areaId: action.areaId,
    problem: action.problem,
    action: action.action,
    responsibles: action.responsibles,
    priority: action.priority,
    status,
    startDate: action.startDate,
    dueDate: action.dueDate,
    progress,
    notes: action.notes,
    steps: action.steps,
  };
}

/**
 * "Minhas tarefas": agenda única com as ações do plano, as etapas e as tarefas
 * pessoais (reuniões do dia a dia), em lista por data ou em calendário.
 */
export function MyActionsScreen() {
  const session = useCurrentSession();
  const { actions, processes, updateAction, permissions, canEditProcess } = usePanorama();
  const loadState = usePanoramaLoadState();
  const tasksApi = usePersonalTasks();
  const { toast } = useToast();

  const [now] = useState(() => new Date());
  const today = todayISO();
  const userName = session.user.name ?? "";
  const firstName = userName.trim().split(/\s+/)[0] ?? "";

  // Preferências lembradas entre visitas (lidas depois da montagem: o HTML do servidor é igual).
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage só existe no cliente.
    setPrefs(readPrefs());
  }, []);
  const updatePrefs = (next: Prefs) => {
    setPrefs(next);
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  };
  const toggleKind = (kind: AgendaKind) => {
    const kinds = prefs.kinds.includes(kind)
      ? prefs.kinds.filter((item) => item !== kind)
      : AGENDA_KINDS.filter((item) => item === kind || prefs.kinds.includes(item));
    // Desligar o último tipo religa todos (lista vazia não ajuda ninguém).
    updatePrefs({ ...prefs, kinds: kinds.length ? kinds : AGENDA_KINDS });
  };

  const defaultDue = addDaysISO(today, DEFAULT_DUE_DAYS);
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selectedDay, setSelectedDay] = useState(today);

  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<Period>(ANY_PERIOD);
  // Trocar o período leva o calendário para onde ele começa (ou volta para hoje),
  // para o usuário não ficar olhando um mês sem nada do filtro.
  const changePeriod = (next: Period) => {
    setPeriod(next);
    const anchor = next.from || next.to || today;
    setMonth(anchor.slice(0, 7));
    setSelectedDay(anchor);
  };
  const [status, setStatus] = useState<AgendaStatus>("abertas");
  // Modal de tarefa: criar (task null) ou editar a tarefa clicada.
  const [newTask, setNewTask] = useState<{ open: boolean; date: string; task: PersonalTask | null }>({
    open: false,
    date: "",
    task: null,
  });
  const openNewTask = useCallback((date: string) => setNewTask({ open: true, date, task: null }), []);
  const openTask = useCallback(
    (task: PersonalTask) => setNewTask({ open: true, date: task.dueDate, task }),
    [],
  );

  // Atalho: "N" abre o cadastro (fora de campos de texto e de outros modais).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "n" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      event.preventDefault();
      openNewTask(defaultDue);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [defaultDue, openNewTask]);

  const processNames = useMemo(
    () => new Map(processes.map((process) => [process.id, process.name])),
    [processes],
  );
  const processName = useCallback((id: string) => processNames.get(id) ?? "", [processNames]);

  const allItems = useMemo(
    () => buildAgendaItems(actions, userName, tasksApi.tasks, today),
    [actions, userName, tasksApi.tasks, today],
  );
  // Concluídas: por padrão só a última semana; com um período escolhido, vale o período.
  const [showAllDone, setShowAllDone] = useState(false);
  const doneWindow = period.preset === "qualquer" && !showAllDone;

  // Busca e período (todos os tipos): base das contagens dos filtros de tipo.
  const searchedItems = useMemo(
    () =>
      filterAgenda(
        allItems,
        { search, from: period.from, to: period.to, kinds: AGENDA_KINDS },
        processName,
      ).filter((item) => !item.done || !doneWindow || withinDoneWindow(item, today)),
    [allItems, search, period.from, period.to, processName, doneWindow, today],
  );
  // Busca, período e tipos valem para lista e calendário; a aba escolhe a situação.
  const filteredItems = useMemo(
    () => searchedItems.filter((item) => prefs.kinds.includes(item.kind)),
    [searchedItems, prefs.kinds],
  );
  const groups = useMemo(() => groupAgenda(filteredItems, today), [filteredItems, today]);
  const statusItems = useMemo(
    () => filteredItems.filter((item) => matchesStatus(item, status)),
    [filteredItems, status],
  );
  const statusCounts = useMemo(
    () => ({
      abertas: filteredItems.filter((item) => matchesStatus(item, "abertas")).length,
      atrasadas: filteredItems.filter((item) => matchesStatus(item, "atrasadas")).length,
      concluidas: filteredItems.filter((item) => matchesStatus(item, "concluidas")).length,
    }),
    [filteredItems],
  );
  const hasFilters = Boolean(search.trim()) || period.preset !== "qualquer";

  const [dialogAction, setDialogAction] = useState<Action | null>(null);
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  }, [actions]);
  const openAction = useCallback((action: Action) => {
    setDialogAction(actionsRef.current.find((item) => item.id === action.id) ?? action);
  }, []);

  const canEditAction = useCallback(
    (action: Action) => permissions.action.update && canEditProcess(action.processId),
    [permissions.action.update, canEditProcess],
  );

  const canToggle = useCallback(
    (item: AgendaItem) => {
      if (item.kind === "task") return true;
      if (!item.action || !canEditAction(item.action)) return false;
      if (item.kind === "step") return true;
      // Ação: sem etapas e em aberto (reabrir é pelo "Desfazer" ou pelo formulário).
      return item.action.steps.length === 0 && !item.done;
    },
    [canEditAction],
  );

  // Etapa: mesma gravação do formulário; o store recalcula % e status (`applySteps`).
  const setStepDone = useCallback(
    (actionId: string, stepId: string, done: boolean) => {
      const current = actionsRef.current.find((item) => item.id === actionId);
      if (!current) return;
      updateAction(current.id, {
        ...current,
        steps: current.steps.map((step) => (step.id === stepId ? { ...step, done } : step)),
      });
    },
    [updateAction],
  );

  const reportTask = useCallback(
    (error: string) => toast({ type: "error", title: "Tarefa não salva", description: error }),
    [toast],
  );

  const onToggle = useCallback(
    async (item: AgendaItem) => {
      if (item.task) {
        const task = item.task;
        const done = !task.done;
        const result = await tasksApi.update(task.id, { done });
        if (!result.ok) return reportTask(result.error);
        if (done) {
          toast({
            type: "success",
            title: "Tarefa concluída",
            description: task.title,
            action: { label: "Desfazer", onClick: () => void tasksApi.update(task.id, { done: false }) },
          });
        }
        return;
      }
      if (item.step && item.action) {
        const done = !item.step.done;
        const actionId = item.action.id;
        const stepId = item.step.id;
        setStepDone(actionId, stepId, done);
        toast({
          type: "success",
          title: done ? "Etapa concluída" : "Etapa reaberta",
          description: item.title,
          action: { label: "Desfazer", onClick: () => setStepDone(actionId, stepId, !done) },
        });
        return;
      }
      const current = actionsRef.current.find((action) => action.id === item.action?.id);
      if (!current || current.status === "concluida") return;
      const previous = { status: current.status, progress: current.progress };
      updateAction(current.id, actionInput(current, "concluida", 100));
      toast({
        type: "success",
        title: "Ação concluída",
        description: item.title,
        action: {
          label: "Desfazer",
          onClick: () => {
            const latest = actionsRef.current.find((action) => action.id === current.id);
            if (latest) updateAction(latest.id, actionInput(latest, previous.status, previous.progress));
          },
        },
      });
    },
    [reportTask, setStepDone, tasksApi, toast, updateAction],
  );

  const onEditTask = useCallback(
    async (task: PersonalTask, patch: PersonalTaskUpdate) => {
      const result = await tasksApi.update(task.id, patch);
      if (!result.ok) reportTask(result.error);
    },
    [reportTask, tasksApi],
  );

  const onRemoveTask = useCallback(
    async (task: PersonalTask) => {
      const result = await tasksApi.remove(task.id);
      if (!result.ok) return reportTask(result.error);
      toast({
        title: "Tarefa excluída",
        description: task.title,
        action: {
          label: "Desfazer",
          onClick: async () => {
            const restored = await tasksApi.create({
              title: task.title,
              dueDate: task.dueDate,
              notes: task.notes,
            });
            if (!restored.ok) return reportTask(restored.error);
            if (task.done && restored.task) void tasksApi.update(restored.task.id, { done: true });
          },
        },
      });
    },
    [reportTask, tasksApi, toast],
  );

  const handlers: AgendaHandlers = useMemo(
    () => ({
      today,
      processName,
      canToggle,
      onToggle,
      onOpenAction: openAction,
      onOpenTask: openTask,
      onEditTask,
      onRemoveTask,
    }),
    [today, processName, canToggle, onToggle, openAction, openTask, onEditTask, onRemoveTask],
  );

  if (loadState.state !== "ready") {
    if (loadState.state === "loading") return <MyActionsSkeleton />;
    return <PlanLoadError retrying={loadState.state === "retrying"} onRetry={loadState.retry} />;
  }

  // Resumo sobre tudo (sem filtros): o que está com a pessoa.
  const allGroups = groupAgenda(allItems, today);
  const lateCount = allGroups.open.atrasadas.length;
  const todayCount = allGroups.open.hoje.length;
  // Contagem de cada tipo com a pesquisa, o período e a aba atuais.
  const kindCounts = Object.fromEntries(
    AGENDA_KINDS.map((kind) => [
      kind,
      searchedItems.filter((item) => item.kind === kind && matchesStatus(item, status)).length,
    ]),
  ) as Record<AgendaKind, number>;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{longToday(now)}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-balance sm:text-3xl">
            {greeting(now.getHours())}
            {firstName ? `, ${firstName}` : ""}
          </h1>
        </div>
        <ul aria-label="Resumo" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {/* "Em aberto" já aparece na aba de situação: aqui só hoje e atrasadas. */}
          {todayCount > 0 ? (
            <li className="flex items-center gap-1.5">
              <ClipboardList aria-hidden="true" className="size-4 text-primary" />
              <span className="font-semibold text-primary tabular-nums">{todayCount}</span>
              para hoje
            </li>
          ) : null}
          {lateCount > 0 ? (
            <li className="flex items-center gap-1.5">
              <Hourglass aria-hidden="true" className="size-4 text-destructive" />
              <span className="font-semibold text-destructive tabular-nums">{lateCount}</span>
              {pluralize(lateCount, "atrasada", "atrasadas")}
            </li>
          ) : null}
        </ul>
      </header>

      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        {/* Busca e período filtram; o cadastro abre num modal. */}
        <div role="search" className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-3 sm:px-5">
          <div className="relative min-w-56 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Pesquisar ações, etapas e tarefas…"
              aria-label="Pesquisar"
              className="bg-background pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpar pesquisa"
                className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            ) : null}
          </div>
          <PeriodFilter value={period} onChange={changePeriod} today={today} />
          <Button onClick={() => openNewTask(defaultDue)} className="pointer-coarse:h-11">
            <Plus data-icon="inline-start" />
            Nova tarefa
            <Kbd className="ml-1 bg-action-foreground/15 text-action-foreground max-sm:hidden">N</Kbd>
          </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2 sm:px-5">
          <div role="tablist" aria-label="Situação" className="-mx-1 flex gap-1">
            {(
              [
                { value: "abertas", label: "Em aberto" },
                { value: "atrasadas", label: "Atrasadas" },
                { value: "concluidas", label: "Concluídas" },
              ] as const
            ).map(({ value, label }) => {
              const selected = status === value;
              const late = value === "atrasadas" && statusCounts.atrasadas > 0;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setStatus(value)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted-foreground outline-none select-none",
                    "transition-colors duration-150 ease-(--ease-out) hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                    "aria-selected:bg-primary/10 aria-selected:text-primary pointer-coarse:h-11",
                  )}
                >
                  {label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums",
                      late ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {statusCounts[value]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Visualização" className="flex rounded-lg bg-muted p-0.5">
            {VIEWS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={prefs.view === value}
                onClick={() => updatePrefs({ ...prefs, view: value })}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-muted-foreground outline-none select-none",
                  "transition-colors duration-150 ease-(--ease-out) hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                  "aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs pointer-coarse:h-10",
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
                {label}
              </button>
            ))}
          </div>

          <div role="group" aria-label="Mostrar" className="flex flex-wrap items-center gap-1">
            {AGENDA_KINDS.map((kind) => {
              const { plural, icon: Icon } = KIND_META[kind];
              const active = prefs.kinds.includes(kind);
              return (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleKind(kind)}
                  title={active ? `Ocultar ${plural.toLowerCase()}` : `Mostrar ${plural.toLowerCase()}`}
                  className={cn(
                    "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium outline-none select-none",
                    "transition-colors duration-150 ease-(--ease-out) focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-10",
                    active
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {plural}
                  <span className="tabular-nums">{kindCounts[kind]}</span>
                </button>
              );
            })}
          </div>
          </div>
        </div>

        {tasksApi.status === "error" && tasksApi.tasks.length === 0 ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 border-b bg-destructive/5 px-4 py-2 text-sm sm:px-5">
            <span className="flex-1 text-destructive">
              Não foi possível carregar suas tarefas pessoais. As ações e etapas continuam abaixo.
            </span>
            <Button variant="outline" size="sm" onClick={() => void tasksApi.refetch()}>
              <RotateCw data-icon="inline-start" />
              Tentar de novo
            </Button>
          </div>
        ) : null}

        {status === "concluidas" && period.preset === "qualquer" ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/30 px-4 py-2 text-sm text-muted-foreground sm:px-5">
            <span aria-live="polite" className="flex-1">
              {showAllDone
                ? "Mostrando todas as concluídas (tarefas concluídas ficam até 30 dias)."
                : `Mostrando as concluídas dos últimos ${DONE_WINDOW_DAYS} dias.`}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setShowAllDone((value) => !value)}>
              {showAllDone ? `Só os últimos ${DONE_WINDOW_DAYS} dias` : "Ver todas"}
            </Button>
          </div>
        ) : null}

        {tasksApi.status === "pending" ? (
          <ListSkeleton />
        ) : prefs.view === "lista" ? (
          <AgendaList groups={groups} status={status} filtered={hasFilters} {...handlers} />
        ) : (
          <AgendaCalendar
            items={statusItems}
            range={{ from: period.from, to: period.to }}
            month={month}
            onMonthChange={setMonth}
            selected={selectedDay}
            onSelect={(day) => {
              setSelectedDay(day);
              if (!day.startsWith(month)) setMonth(day.slice(0, 7));
            }}
            onAdd={openNewTask}
            {...handlers}
          />
        )}
      </div>

      <NewTaskDialog
        open={newTask.open}
        onOpenChange={(open) => setNewTask((current) => ({ ...current, open }))}
        api={tasksApi}
        defaultDate={newTask.date || defaultDue}
        today={today}
        task={newTask.task}
      />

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

function ListSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Carregando…</span>
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex items-center gap-3 border-b px-4 py-3 sm:px-5">
          <Skeleton className="size-5 rounded-md" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-4 w-12" />
        </div>
      ))}
    </div>
  );
}

function MyActionsSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex flex-col gap-5">
      <span className="sr-only">Carregando suas tarefas…</span>
      <div aria-hidden="true" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-8 w-60" />
          </div>
          <Skeleton className="h-5 w-64" />
        </div>
        <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
          <div className="flex gap-2 border-b px-4 py-3 sm:px-5">
            <Skeleton className="h-8 flex-1" />
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-8 w-28" />
          </div>
          <div className="flex justify-between border-b px-4 py-2 sm:px-5">
            <Skeleton className="h-7 w-48" />
            <Skeleton className="h-7 w-64" />
          </div>
          <ListSkeleton />
        </div>
      </div>
    </div>
  );
}
