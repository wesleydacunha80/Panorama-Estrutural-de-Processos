"use client";

import { useMemo } from "react";
import { CalendarClock, ListChecks, Lock, UserRound } from "lucide-react";
import { ActionQuickStatusPopover } from "@/components/panorama/action-quick-status-popover";
import { PriorityBadge } from "@/components/panorama/status";
import {
  daysUntil,
  deadlineLabel,
  formatDate,
  todayISO,
} from "@/lib/panorama/format";
import { isStepLate, nextStep } from "@/lib/panorama/steps";
import {
  effectiveActionStatus,
  type ManualActionStatus,
} from "@/lib/panorama/action-status";
import { usePanorama } from "@/lib/panorama/store";
import {
  ACTION_STATUS_META,
  type Action,
  type Area,
  type Process,
} from "@/lib/panorama/types";
import { cn } from "@/lib/utils";
import { formatResponsibles } from "@/lib/panorama/responsibles";

/** Em aberto primeiro, pelo prazo mais próximo; concluídas no fim. */
function compareByUrgency(a: Action, b: Action) {
  const doneA = a.status === "concluida";
  const doneB = b.status === "concluida";
  if (doneA !== doneB) return doneA ? 1 : -1;
  // Sem prazo vai depois das que têm.
  return (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
}

/** Plano de Ação no celular: um cartão por ação, no lugar da grade. */
export function ActionCards({
  actions,
  areaById,
  processById,
  onOpenAction,
  canEdit,
  onChangeStatus,
  className,
}: {
  actions: Action[];
  areaById: Map<string, Area>;
  processById: Map<string, Process>;
  onOpenAction: (action: Action) => void;
  /** Pode editar a ação. Sem ele, usa as permissões do perfil e do processo. */
  canEdit?: (action: Action) => boolean;
  /** Troca rápida de status pelo selo. Sem ela, o selo grava direto no store. */
  onChangeStatus?: (action: Action, status: ManualActionStatus) => void;
  className?: string;
}) {
  const today = todayISO();
  const { permissions, canEditProcess } = usePanorama();
  const isEditable =
    canEdit ??
    ((action: Action) =>
      permissions.action.update && canEditProcess(action.processId));
  const sorted = useMemo(() => [...actions].sort(compareByUrgency), [actions]);

  return (
    <ul aria-label="Ações, da mais urgente à concluída" className={cn("divide-y", className)}>
      {sorted.map((action) => {
        const area = areaById.get(action.areaId);
        const process = processById.get(action.processId);
        const open = action.status !== "concluida";
        const days = action.dueDate ? daysUntil(action.dueDate, today) : null;
        const late = open && days !== null && days < 0;
        // Status exibido: prazo vencido = "Atrasada" (mesma regra do `late`).
        const shownStatus = effectiveActionStatus(action, today);
        const next = nextStep(action.steps);
        const nextLate = next ? isStepLate(next, today) : false;
        const editable = isEditable(action);

        return (
          <li
            key={action.id}
            // O botão do título cobre o cartão inteiro (::after); o selo de
            // status fica por cima e abre o menu rápido.
            className="relative flex min-w-0 flex-col gap-2 border-l-4 px-3 py-3 has-[[data-card-open]:active]:bg-muted/60"
            style={{ borderLeftColor: area?.color ?? "transparent" }}
          >
            <span className="flex w-full items-center gap-1.5">
              <span
                className={cn(
                  "text-xs font-bold",
                  editable ? "text-primary" : "text-muted-foreground",
                )}
              >
                {action.id}
              </span>
              {editable ? null : (
                <Lock
                  role="img"
                  aria-label="Somente visualização"
                  className="size-3 shrink-0 text-muted-foreground"
                />
              )}
              <PriorityBadge priority={action.priority} className="ml-auto" />
              <ActionQuickStatusPopover
                action={action}
                today={today}
                editable={editable}
                onChangeStatus={onChangeStatus}
              />
            </span>

            <button
              type="button"
              data-card-open=""
              onClick={() => onOpenAction(action)}
              className="line-clamp-2 text-left text-sm leading-snug font-semibold break-words outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
            >
              {action.action || action.problem}
            </button>
            {action.action && action.problem ? (
              <span className="line-clamp-2 text-xs leading-snug break-words text-muted-foreground">
                {action.problem}
              </span>
            ) : null}
            <span className="w-full truncate text-xs text-muted-foreground">
              {[area?.name, process?.name].filter(Boolean).join(" › ")}
            </span>

            <span className="flex w-full items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    ACTION_STATUS_META[shownStatus].barClass,
                  )}
                  style={{ width: `${action.progress}%` }}
                />
              </span>
              <span className="text-xs font-semibold tabular-nums">
                {action.progress}%
              </span>
            </span>

            <span className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="flex min-w-0 items-center gap-1">
                <UserRound aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">{formatResponsibles(action.responsibles)}</span>
              </span>
              {days !== null ? (
                <span
                  className={cn(
                    "flex items-center gap-1",
                    late && "font-semibold text-destructive",
                  )}
                >
                  <CalendarClock aria-hidden="true" className="size-3.5 shrink-0" />
                  {/* Perto do prazo, os dias dizem mais que a data. */}
                  {open && days <= 7
                    ? deadlineLabel(days)
                    : formatDate(action.dueDate)}
                </span>
              ) : null}
              {action.steps.length > 0 ? (
                <span
                  className={cn(
                    "flex items-center gap-1 tabular-nums",
                    nextLate && "font-semibold text-destructive",
                  )}
                >
                  <ListChecks aria-hidden="true" className="size-3.5 shrink-0" />
                  {action.steps.filter((step) => step.done).length}/
                  {action.steps.length} etapas
                  {nextLate ? " · etapa vencida" : ""}
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
