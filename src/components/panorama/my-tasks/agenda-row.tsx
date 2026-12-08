"use client";

import { memo, useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { Check, ClipboardList, ListChecks, StickyNote, Target, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { AgendaItem, AgendaKind } from "@/lib/panorama/agenda";
import { daysUntil, deadlineLabel, formatDate, formatShortDate } from "@/lib/panorama/format";
import type { PersonalTask, PersonalTaskUpdate } from "@/lib/panorama/personal-tasks";
import type { Action } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";
import { isPendingTask } from "./use-personal-tasks";

export const KIND_META: Record<AgendaKind, { label: string; plural: string; icon: LucideIcon }> = {
  action: { label: "Ação", plural: "Ações", icon: Target },
  step: { label: "Etapa", plural: "Etapas", icon: ListChecks },
  task: { label: "Tarefa", plural: "Tarefas", icon: ClipboardList },
};

export type AgendaHandlers = {
  today: string;
  processName: (processId: string) => string;
  canToggle: (item: AgendaItem) => boolean;
  onToggle: (item: AgendaItem) => void;
  onOpenAction: (action: Action) => void;
  /** Abre o modal de edição da tarefa. */
  onOpenTask: (task: PersonalTask) => void;
  onEditTask: (task: PersonalTask, patch: PersonalTaskUpdate) => void;
  onRemoveTask: (task: PersonalTask) => void;
};

function addDays(iso: string, days: number) {
  const date = parseISO(iso);
  date.setDate(date.getDate() + days);
  return format(date, "yyyy-MM-dd");
}

export function shortDateLabel(iso: string, today: string) {
  if (!iso) return "Sem prazo";
  const days = daysUntil(iso, today);
  if (days === 0) return "Hoje";
  if (days === 1) return "Amanhã";
  if (days === -1) return "Ontem";
  return formatShortDate(iso, today);
}

/** Linha da agenda: check, título, tipo e contexto, data (e, nas tarefas, editar/excluir). */
/** Concluir: mostra o "Concluída" por este tempo antes de recolher a linha. */
const COMPLETE_SHOW_MS = 700;
/** Duração do recolhimento (igual à transição CSS abaixo). */
const COMPLETE_EXIT_MS = 280;

export const AgendaRow = memo(function AgendaRow({
  item,
  hideDate = false,
  exitOnComplete = true,
  ...handlers
}: AgendaHandlers & {
  item: AgendaItem;
  hideDate?: boolean;
  /** Lista de abertos: ao concluir, a linha recolhe e sai. No calendário, fica. */
  exitOnComplete?: boolean;
}) {
  const { today, canToggle, onToggle, onOpenAction, onOpenTask, onEditTask, onRemoveTask } = handlers;
  const task = item.task;
  const pending = task ? isPendingTask(task) : false;
  const [dateOpen, setDateOpen] = useState(false);

  // Conclusão em duas fases: primeiro mostra "Concluída" (check, riscado, cor),
  // depois recolhe a linha e só então grava. Clicar de novo no meio cancela.
  const [phase, setPhase] = useState<"idle" | "done" | "leaving">("idle");
  const timers = useRef<number[]>([]);
  const commitRef = useRef<() => void>(() => {});
  commitRef.current = () => onToggle(item);
  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };
  // Saiu da tela no meio da animação (trocou de aba, filtro): grava mesmo assim.
  useEffect(
    () => () => {
      if (timers.current.length) {
        clearTimers();
        commitRef.current();
      }
    },
    [],
  );
  const handleToggle = () => {
    if (phase !== "idle") {
      clearTimers();
      setPhase("idle");
      return;
    }
    if (item.done || !exitOnComplete) {
      onToggle(item);
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase("done");
    timers.current = [
      window.setTimeout(() => setPhase("leaving"), reduced ? 400 : COMPLETE_SHOW_MS),
      window.setTimeout(
        () => {
          timers.current = [];
          commitRef.current();
        },
        reduced ? 400 : COMPLETE_SHOW_MS + COMPLETE_EXIT_MS,
      ),
    ];
  };
  const shownDone = item.done || phase !== "idle";
  const meta = KIND_META[item.kind];
  const KindIcon = meta.icon;
  const toggleable = canToggle(item) && !pending;

  const context =
    item.kind === "step"
      ? [item.action?.action, handlers.processName(item.action?.processId ?? "")]
      : item.kind === "action"
        ? [
            handlers.processName(item.action?.processId ?? ""),
            item.action?.steps.length
              ? `${item.action.steps.filter((step) => step.done).length}/${item.action.steps.length} etapas`
              : "",
          ]
        : [];

  const dateTone = item.done
    ? "text-muted-foreground"
    : item.overdue
      ? "text-destructive"
      : item.dueDate === today
        ? "font-semibold text-primary"
        : "text-muted-foreground";
  const dateTitle = item.dueDate
    ? `${formatDate(item.dueDate)}${item.done ? "" : ` · ${deadlineLabel(daysUntil(item.dueDate, today))}`}`
    : "Sem prazo";

  const pickDate = (next: string) => {
    setDateOpen(false);
    if (task && next && next !== task.dueDate) onEditTask(task, { dueDate: next });
  };

  const verb = phase !== "idle" ? "Desfazer conclusão de" : item.done ? "Reabrir" : "Concluir";
  const checkbox = (
    // Prévia do check: aparece leve ao passar pela linha e firme sobre a caixa.
    <span className="group/check relative grid shrink-0 place-items-center">
      <Checkbox
        checked={shownDone}
        disabled={!toggleable}
        onCheckedChange={handleToggle}
        aria-label={`${verb} ${meta.label.toLowerCase()}: ${item.title}`}
        title={
          toggleable
            ? `${verb} ${meta.label.toLowerCase()}`
            : item.kind === "action" && item.action?.steps.length
              ? "Concluída pelas etapas"
              : "Sem permissão para alterar"
        }
        className={cn(
          "size-5 rounded-md transition-colors duration-150 ease-(--ease-out) disabled:opacity-60 [&_svg]:size-4",
          "data-checked:border-success data-checked:bg-success dark:data-checked:bg-success",
          // O check entra com um leve "pop" ao concluir.
          "data-checked:[&_svg]:animate-in data-checked:[&_svg]:zoom-in-50 data-checked:[&_svg]:duration-200 motion-reduce:[&_svg]:animate-none",
          toggleable && !shownDone && "hover:border-success hover:bg-success/10",
        )}
      />
      {toggleable && !shownDone ? (
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className={cn(
            "pointer-events-none absolute size-3.5 scale-50 text-success opacity-0",
            "transition-[opacity,scale] duration-200 ease-(--ease-out) motion-reduce:transition-none",
            "group-hover/row:scale-90 group-hover/row:opacity-35",
            // `!`: sobre a caixa vale mais que o hover da linha.
            "group-hover/check:scale-100! group-hover/check:opacity-100!",
          )}
        />
      ) : null}
    </span>
  );

  const titleClass = cn(
    "block w-full truncate text-left text-sm font-medium transition-colors duration-200 ease-(--ease-out)",
    shownDone && "font-normal text-muted-foreground line-through decoration-muted-foreground/50",
    pending && "text-muted-foreground",
  );

  return (
    // Recolhe a altura (grid 1fr → 0fr) e some ao sair da lista depois de concluída.
    <div
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-[280ms] ease-(--ease-out) motion-reduce:transition-none",
        phase === "leaving" ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
      )}
    >
    <div className="min-h-0 overflow-hidden">
    <div
      className={cn(
        "group/row flex min-h-12 items-center gap-3 px-4 transition-colors duration-200 ease-(--ease-out) hover:bg-muted/50 sm:px-5",
        phase !== "idle" && "bg-success/8 hover:bg-success/8",
      )}
    >
      {checkbox}

      <div className="min-w-0 flex-1 py-2">
        {/* Clicar abre o modal: da tarefa (editar) ou da ação. */}
        <button
          type="button"
          disabled={pending}
          onClick={() => (task ? onOpenTask(task) : item.action && onOpenAction(item.action))}
          title={task ? "Editar tarefa" : "Abrir ação"}
          className={cn(
            titleClass,
            "rounded-md outline-none hover:underline hover:underline-offset-3 focus-visible:ring-3 focus-visible:ring-ring/50",
          )}
        >
          {item.title || "Sem título"}
        </button>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <KindIcon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="shrink-0">{meta.label}</span>
          {context.filter(Boolean).length ? (
            <span className="truncate">· {context.filter(Boolean).join(" · ")}</span>
          ) : null}
          {task?.notes ? (
            // Observação: a primeira linha aqui; o texto todo no title e no modal.
            <span title={task.notes} className="flex min-w-0 items-center gap-1">
              <span aria-hidden="true">·</span>
              <StickyNote aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="sr-only">Observações:</span>
              <span className="truncate">{task.notes.split("\n")[0]}</span>
            </span>
          ) : null}
        </span>
      </div>

      {phase !== "idle" ? (
        <span
          role="status"
          className="inline-flex shrink-0 animate-in items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-xs font-semibold text-success duration-200 fade-in zoom-in-90 motion-reduce:animate-none"
        >
          <Check aria-hidden="true" strokeWidth={3} className="size-3.5" />
          Concluída
        </span>
      ) : null}

      {hideDate ? null : task ? (
        <Popover open={dateOpen} onOpenChange={setDateOpen}>
          <PopoverTrigger
            disabled={pending}
            aria-label={`Data: ${formatDate(item.dueDate)}. Alterar data`}
            title={dateTitle}
            className={cn(
              "shrink-0 rounded-md px-1.5 py-1 text-xs font-medium tabular-nums outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:py-2.5",
              dateTone,
            )}
          >
            {shortDateLabel(item.dueDate, today)}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto gap-1 p-1.5">
            <Calendar
              autoFocus
              mode="single"
              required
              selected={parseISO(item.dueDate)}
              onSelect={(date) => pickDate(format(date, "yyyy-MM-dd"))}
            />
            <div className="flex items-center justify-end gap-1 border-t px-1 pt-1.5">
              <Button type="button" variant="ghost" size="sm" onClick={() => pickDate(today)}>
                Hoje
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => pickDate(addDays(today, 1))}>
                Amanhã
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        <span title={dateTitle} className={cn("shrink-0 px-1.5 text-xs font-medium tabular-nums", dateTone)}>
          {shortDateLabel(item.dueDate, today)}
        </span>
      )}

      {task ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={pending}
          onClick={() => onRemoveTask(task)}
          aria-label={`Excluir: ${item.title}`}
          title="Excluir"
          className="relative -mr-1.5 shrink-0 text-muted-foreground opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 hover:text-destructive focus-visible:opacity-100 pointer-coarse:opacity-100 pointer-coarse:after:absolute pointer-coarse:after:-inset-2"
        >
          <Trash2 />
        </Button>
      ) : (
        // Mesmo espaço do botão de excluir: as datas ficam alinhadas na coluna.
        <span aria-hidden="true" className="-mr-1.5 size-7 shrink-0" />
      )}
    </div>
    </div>
    </div>
  );
});
