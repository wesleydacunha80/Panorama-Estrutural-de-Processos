"use client";

import Link from "next/link";
import { daysUntil, deadlineLabel, pluralize } from "@/lib/panorama/format";
import { isStepLate, stepsOverview } from "@/lib/panorama/steps";
import type { Action, ActionStep } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";
import { formatResponsibles, stepResponsibles } from "@/lib/panorama/responsibles";

/** Quantas ações mostrar; o restante fica no link para o plano. */
const ACTION_LIMIT = 5;
/** Acima disso, os quadradinhos viram uma barra. */
const MAX_SQUARES = 12;

/** Um quadradinho por etapa. Decorativo: o "1/4" e o prazo já estão em texto. */
function StepTrack({ steps, today }: { steps: ActionStep[]; today: string }) {
  if (steps.length > MAX_SQUARES) {
    const done = steps.filter((step) => step.done).length;
    return (
      <span
        aria-hidden="true"
        className="block h-2 w-28 shrink-0 overflow-hidden rounded-full bg-muted"
      >
        <span
          className="block h-full bg-emerald-500"
          style={{ width: `${(done / steps.length) * 100}%` }}
        />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="flex shrink-0 gap-1">
      {steps.map((step) => (
        <span
          key={step.id}
          title={step.title}
          className={cn(
            "size-2.5 rounded-xs",
            step.done
              ? "bg-emerald-500"
              : isStepLate(step, today)
                ? "bg-destructive"
                : "bg-muted-foreground/30",
          )}
        />
      ))}
    </span>
  );
}

/** Em que etapa está cada ação em aberto, das mais urgentes para as demais. */
export function ActionStepsOverview({
  actions,
  today,
  onOpenAction,
}: {
  actions: Action[];
  today: string;
  onOpenAction: (action: Action) => void;
}) {
  const { rows, total, done, late, withoutSteps } = stepsOverview(actions, today);
  if (rows.length === 0 && withoutSteps === 0) return null;
  const rest = rows.length - ACTION_LIMIT;

  return (
    <div className="mt-5 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
        <h3>Etapas das ações em aberto</h3>
        {total > 0 ? (
          <span className="tabular-nums">
            {done} de {total}
            {late > 0 ? (
              <span className="text-destructive">
                {" "}
                · {late} {pluralize(late, "atrasada", "atrasadas")}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>

      {rows.length > 0 ? (
        <ul className="-mx-4 mt-2 divide-y divide-border border-y border-border">
          {rows.slice(0, ACTION_LIMIT).map(({ action, next }) => {
            const days = daysUntil(next.dueDate, today);
            const responsible = formatResponsibles(stepResponsibles(next, action));
            return (
              <li key={action.id}>
                <button
                  type="button"
                  onClick={() => onOpenAction(action)}
                  className="grid w-full gap-1 px-4 py-2.5 text-left transition-colors hover:bg-muted/50"
                >
                  <span className="flex min-w-0 items-center gap-1.5 text-sm">
                    <span className="shrink-0 font-semibold whitespace-nowrap text-primary">
                      {action.id}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {action.action || action.problem}
                    </span>
                    <StepTrack steps={action.steps} today={today} />
                    <span className="shrink-0 text-xs font-semibold tabular-nums">
                      {action.steps.filter((step) => step.done).length}/
                      {action.steps.length}
                      <span className="sr-only"> etapas concluídas</span>
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">
                      Agora: <span className="text-foreground">{next.title}</span>
                      {responsible ? ` · ${responsible}` : ""}
                    </span>
                    <span
                      className={cn(
                        "shrink-0",
                        days < 0
                          ? "font-semibold text-destructive"
                          : days <= 3 && "font-semibold text-amber-600",
                      )}
                    >
                      {deadlineLabel(days)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {rest > 0 ? (
        <Link
          href="/user/plano-de-acao?etapas=em-aberto"
          className="mt-2 inline-block text-xs font-semibold text-primary no-underline hover:underline"
        >
          Mais {rest} no plano de ação →
        </Link>
      ) : null}
      {withoutSteps > 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          <Link
            href="/user/plano-de-acao?etapas=sem-etapas"
            className="text-inherit no-underline hover:underline"
          >
            {withoutSteps}{" "}
            {pluralize(withoutSteps, "ação em aberto", "ações em aberto")} sem etapas →
          </Link>
        </p>
      ) : null}
    </div>
  );
}
