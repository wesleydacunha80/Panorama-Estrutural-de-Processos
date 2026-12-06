"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Check, ChevronDown } from "lucide-react";
import { ActionStatusBadge } from "@/components/panorama/status";
import { useToast } from "@/components/ui/toast";
import { useBottomNavCollisionPadding } from "@/lib/bottom-nav";
import {
  MANUAL_ACTION_STATUSES,
  effectiveActionStatus,
  isActionOverdue,
  storedActionStatus,
  type ManualActionStatus,
} from "@/lib/panorama/action-status";
import { formatDate, todayISO } from "@/lib/panorama/format";
import { usePanorama } from "@/lib/panorama/store";
import {
  ACTION_STATUS_META,
  type Action,
  type ActionInput,
} from "@/lib/panorama/types";
import { cn } from "@/lib/utils";

/**
 * Por que o status não pode ser escolhido, ou `null`. Com etapas, % e status
 * vêm delas (ver `applySteps`): concluída só com todas feitas, e com alguma
 * feita a ação já está em andamento.
 */
function blockedReason(action: Action, status: ManualActionStatus): string | null {
  const total = action.steps.length;
  if (total === 0) return null;
  const done = action.steps.filter((step) => step.done).length;
  if (status === "concluida") {
    return done < total ? "Conclua todas as etapas para concluir a ação." : null;
  }
  if (done === total) return "Reabra uma etapa para mudar o status.";
  if (status === "pendente" && done > 0) {
    return "Com etapas concluídas, a ação fica em andamento.";
  }
  return null;
}

function toInput(action: Action, status: ManualActionStatus): ActionInput {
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
    // Sem etapas, concluir leva o % a 100; com etapas, o store recalcula.
    progress:
      status === "concluida" && action.steps.length === 0
        ? 100
        : Math.min(100, Math.max(0, Math.round(action.progress || 0))),
    notes: action.notes,
    steps: action.steps,
  };
}

/**
 * Selo de status do cartão que abre um menu para trocar o status salvo, sem
 * abrir o formulário inteiro. Sem permissão, mostra só o selo.
 */
export function ActionQuickStatusPopover({
  action,
  today = todayISO(),
  editable,
  onChangeStatus,
}: {
  action: Action;
  today?: string;
  /** Pode editar esta ação. Sem valor, usa as permissões do perfil e do processo. */
  editable?: boolean;
  /** Troca de status com as regras de quem chama. Sem ela, grava direto no store. */
  onChangeStatus?: (action: Action, status: ManualActionStatus) => void;
}) {
  const collisionPadding = useBottomNavCollisionPadding();
  const { permissions, canEditProcess, updateAction } = usePanorama();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);

  const shown = effectiveActionStatus(action, today);
  const canEdit =
    editable ?? (permissions.action.update && canEditProcess(action.processId));

  if (!canEdit) return <ActionStatusBadge status={shown} />;

  const stored = storedActionStatus(action.status);
  const overdue = isActionOverdue(action, today);
  const title = action.action || action.problem;

  const choose = (status: ManualActionStatus) => {
    setOpen(false);
    if (status === stored) return;
    if (onChangeStatus) {
      onChangeStatus(action, status);
      return;
    }
    const input = toInput(action, status);
    updateAction(action.id, input);
    if (isActionOverdue(input, today)) {
      toast({
        title: `Ação ${action.id} continua atrasada`,
        description: `O status salvo agora é "${ACTION_STATUS_META[status].label}". Ela sai de "Atrasada" quando for concluída ou o prazo for ajustado.`,
      });
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`Status: ${ACTION_STATUS_META[shown].label}. Alterar status da ação ${action.id}`}
        // Área de toque de 44px sem aumentar o cartão: as margens negativas
        // devolvem a altura extra.
        className="group/status relative z-10 -my-3 -mr-2 inline-flex h-11 items-center gap-0.5 rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:ring-2 data-popup-open:ring-ring/50"
      >
        <ActionStatusBadge
          status={shown}
          className="transition-[filter] group-active/status:brightness-95"
        />
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 text-muted-foreground transition-transform duration-150 ease-out group-data-popup-open/status:rotate-180"
        />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner
          collisionPadding={collisionPadding}
          sideOffset={4}
          align="end"
          className="z-50"
        >
          <Popover.Popup className="w-72 max-w-[calc(100vw-2rem)] origin-(--transform-origin) rounded-xl bg-popover p-2 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <Popover.Title className="truncate px-2 pt-1 text-sm font-semibold">
              Status de {action.id}
            </Popover.Title>
            <Popover.Description className="truncate px-2 text-xs text-muted-foreground">
              {title}
            </Popover.Description>

            <div role="group" aria-label="Status" className="mt-2 flex flex-col gap-0.5">
              {MANUAL_ACTION_STATUSES.map((status) => {
                const active = stored === status;
                const reason = active ? null : blockedReason(action, status);
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={active}
                    aria-disabled={reason ? true : undefined}
                    onClick={() => {
                      if (!reason) choose(status);
                    }}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                      active && "bg-muted font-semibold",
                      !active && !reason && "hover:bg-muted/70 active:bg-muted",
                      reason && "cursor-not-allowed",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn("size-2 shrink-0 rounded-full", reason && "opacity-40")}
                      style={{ backgroundColor: ACTION_STATUS_META[status].color }}
                    />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={cn(reason && "text-muted-foreground")}>
                        {ACTION_STATUS_META[status].label}
                      </span>
                      {reason ? (
                        <span className="text-xs leading-snug text-muted-foreground">
                          {reason}
                        </span>
                      ) : null}
                    </span>
                    {active ? (
                      <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {overdue ? (
              <p className="mt-2 rounded-lg bg-critical/8 px-2 py-1.5 text-xs leading-snug text-foreground">
                <span className="font-semibold text-critical">Atrasada</span> vem do
                prazo ({formatDate(action.dueDate)}), não é escolhida aqui. A ação sai
                de Atrasada quando for concluída ou o prazo for ajustado.
              </p>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
