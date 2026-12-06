"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CalendarClock, ChevronDown, TriangleAlert } from "lucide-react";
import { daysUntil, deadlineLabel, pluralize } from "@/lib/panorama/format";
import {
  DUE_SOON_DAYS,
  dueSoonSteps,
  lateSteps,
  type StepFilter,
} from "@/lib/panorama/steps";
import type { Action, ActionStep } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";
import { formatResponsibles, stepResponsibles } from "@/lib/panorama/responsibles";

/** Quantas etapas listar em cada aviso. */
const STEP_LIMIT = 6;

type StepRow = { action: Action; step: ActionStep };

/** Avisos de etapas vencidas (crítico) e perto de vencer (alerta). */
export function StepsAlert({
  actions,
  today,
  onOpenAction,
  onShowAll,
  scrollOnMobile = false,
  collapseOnMobile = scrollOnMobile,
}: {
  actions: Action[];
  today: string;
  onOpenAction: (action: Action) => void;
  /** No celular, uma linha que rola para o lado em vez de várias linhas. */
  scrollOnMobile?: boolean;
  /**
   * No celular, os dois avisos viram uma linha de resumo que abre com um toque
   * (ex.: "3 etapas vencidas · 2 a vencer"). Padrão: igual a `scrollOnMobile`.
   */
  collapseOnMobile?: boolean;
  /** Filtra na própria tela; sem ele, um link leva ao Plano de Ação filtrado. */
  onShowAll?: (filter: StepFilter) => void;
}) {
  const late = lateSteps(actions, today);
  const soon = dueSoonSteps(actions, today);
  const [expanded, setExpanded] = useState(false);
  const sectionsId = useId();

  if (late.length === 0 && soon.length === 0) return null;

  const sections = (
    <>
      <AlertSection
        tone="late"
        title={`${late.length} ${pluralize(late.length, "etapa vencida", "etapas vencidas")}`}
        rows={late}
        today={today}
        onOpenAction={onOpenAction}
        onShowAll={onShowAll}
        scrollOnMobile={scrollOnMobile}
      />
      <AlertSection
        tone="soon"
        title={`${soon.length} ${pluralize(soon.length, "etapa vence", "etapas vencem")} em até ${DUE_SOON_DAYS} dias`}
        rows={soon}
        today={today}
        onOpenAction={onOpenAction}
        onShowAll={onShowAll}
        scrollOnMobile={scrollOnMobile}
      />
    </>
  );

  if (!collapseOnMobile) return sections;

  const summary = [
    late.length > 0
      ? `${late.length} ${pluralize(late.length, "etapa vencida", "etapas vencidas")}`
      : null,
    soon.length > 0
      ? `${soon.length} a vencer${late.length > 0 ? "" : ` em até ${DUE_SOON_DAYS} dias`}`
      : null,
  ];
  const SummaryIcon = late.length > 0 ? TriangleAlert : CalendarClock;

  return (
    <>
      {/* Celular: uma linha só, para a lista começar logo abaixo. */}
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={sectionsId}
        onClick={() => setExpanded((value) => !value)}
        className={cn(
          "flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 md:hidden",
          late.length > 0
            ? "border-critical/30 bg-critical/5"
            : "border-warning/50 bg-warning/10",
        )}
      >
        <SignalIcon icon={SummaryIcon} tone={late.length > 0 ? "late" : "soon"} />
        <span className="min-w-0 flex-1 truncate">
          {summary[0] ? (
            <span className="font-bold text-critical">{summary[0]}</span>
          ) : null}
          {summary[0] && summary[1] ? (
            <>
              <span aria-hidden="true" className="text-muted-foreground"> · </span>
              <span className="sr-only">, </span>
            </>
          ) : null}
          {summary[1] ? <span className="font-semibold">{summary[1]}</span> : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out",
            expanded && "rotate-180",
          )}
        />
      </button>
      <div
        id={sectionsId}
        className={cn("contents", !expanded && "max-md:hidden")}
      >
        {sections}
      </div>
    </>
  );
}

function AlertSection({
  tone,
  title,
  rows,
  today,
  onOpenAction,
  onShowAll,
  scrollOnMobile,
}: {
  scrollOnMobile: boolean;
  tone: "late" | "soon";
  title: string;
  rows: StepRow[];
  today: string;
  onOpenAction: (action: Action) => void;
  onShowAll?: (filter: StepFilter) => void;
}) {
  const titleId = useId();
  if (rows.length === 0) return null;

  const late = tone === "late";
  const filter: StepFilter = late ? "vencidas" : "a-vencer";
  const Icon = late ? TriangleAlert : CalendarClock;
  // Âmbar do tema é claro demais para texto no fundo claro: o sinal fica no
  // ícone, na borda e na tinta; o texto usa a cor do texto (âmbar só no escuro).
  const textColor = late ? "text-critical" : "text-foreground dark:text-warning";


  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        "rounded-xl border p-3 sm:p-4",
        late ? "border-critical/30 bg-critical/5" : "border-warning/50 bg-warning/10",
      )}
    >
      <div className="flex items-start gap-2.5">
        <SignalIcon icon={Icon} tone={tone} className="mt-px" />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className={cn("text-sm font-bold", textColor)}>
            {title}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Abra uma etapa para ver a ação.
          </p>
          <ul
            className={cn(
              "mt-2.5 flex flex-wrap gap-1.5",
              scrollOnMobile &&
                "max-md:flex-nowrap max-md:overflow-x-auto max-md:pb-1 max-md:*:max-w-none max-md:*:shrink-0",
            )}
          >
            {rows.slice(0, STEP_LIMIT).map(({ action, step }) => {
              const responsible = formatResponsibles(stepResponsibles(step, action));
              return (
                <li key={`${action.id}:${step.id}`} className="max-w-full">
                  <button
                    type="button"
                    title={`${step.title} — ${action.action || action.problem}`}
                    onClick={() => onOpenAction(action)}
                    className={cn(
                      "flex max-w-full items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs font-semibold transition-colors",
                      late
                        ? "hover:border-critical/40 hover:bg-critical/5"
                        : "hover:border-warning/60 hover:bg-warning/10",
                    )}
                  >
                    <span className="shrink-0 text-primary">{action.id}</span>
                    <span className="max-w-60 truncate">{step.title}</span>
                    {responsible ? (
                      <span className="max-w-32 truncate font-normal text-muted-foreground">
                        · {responsible}
                      </span>
                    ) : null}
                    <span className={cn("shrink-0", textColor)}>
                      {deadlineLabel(daysUntil(step.dueDate, today))}
                    </span>
                  </button>
                </li>
              );
            })}
            {rows.length > STEP_LIMIT ? (
              <li className="self-center text-xs text-muted-foreground">
                e mais {rows.length - STEP_LIMIT}
              </li>
            ) : null}
            <li className="self-center text-xs font-semibold text-primary">
              {onShowAll ? (
                <button
                  type="button"
                  onClick={() => onShowAll(filter)}
                  className="px-1 hover:underline"
                >
                  Filtrar na lista
                </button>
              ) : (
                <Link
                  href={`/user/plano-de-acao?etapas=${filter}`}
                  className="px-1 no-underline hover:underline"
                >
                  Ver no plano de ação →
                </Link>
              )}
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

/**
 * Ícone do aviso sobre a cor do status, com o par de texto do tema: o âmbar de
 * alerta é claro demais para um ícone solto no fundo claro.
 */
function SignalIcon({
  icon: Icon,
  tone,
  className,
}: {
  icon: typeof TriangleAlert;
  tone: "late" | "soon";
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-md",
        tone === "late"
          ? "bg-critical text-critical-foreground"
          : "bg-warning text-warning-foreground",
        className,
      )}
    >
      <Icon className="size-3.5" />
    </span>
  );
}
