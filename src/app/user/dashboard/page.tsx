"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  Lightbulb,
  ChevronRight,
  ClipboardList,
  ListChecks,
  Plus,
  TriangleAlert,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Status, StatusIndicator, StatusLabel } from "@/components/ui/status";
import { PanoramaShell } from "@/components/panorama/panorama-shell";
import { Donut } from "@/components/panorama/donut";
import { ActionDialog } from "@/components/panorama/action-dialog";
import { ActionStepsOverview } from "@/components/panorama/action-steps-overview";
import { StepsAlert } from "@/components/panorama/steps-alert";
import { StatusIcon } from "@/components/panorama/status";
import { catalogIds, statusInfo } from "@/lib/panorama/lookup";
import { computeInsights, type InsightTone } from "@/lib/panorama/insights";
import { usePanorama } from "@/lib/panorama/store";
import { readableTextColor } from "@/lib/panorama/colors";
import {
  daysUntil,
  deadlineLabel,
  formatDate,
  formatDateTime,
  formatPercent,
  percent,
  pluralize,
  todayISO,
} from "@/lib/panorama/format";
import { countByEffectiveStatus } from "@/lib/panorama/action-status";
import { formatResponsibles, stepResponsibles } from "@/lib/panorama/responsibles";
import type { Action } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";

/** Quantos itens mostrar no alerta e na lista de prazos. */
const ALERT_LIMIT = 6;
const DEADLINE_LIMIT = 5;

function KpiCard({
  label,
  shortLabel,
  value,
  hint,
  color,
  href,
}: {
  label: string;
  /** Rótulo curto para o celular, quando o completo não cabe. */
  shortLabel?: string;
  value: number;
  hint: string;
  color: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      title={`Ver no Panorama: ${label}`}
      className="group overflow-hidden rounded-xl bg-card no-underline shadow-xs ring-1 ring-foreground/10 transition-[box-shadow,transform] duration-200 ease-out hover:shadow-md motion-safe:active:scale-[0.99] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div
        className="flex items-center justify-between gap-2 px-3 py-2 text-xs font-bold tracking-wide uppercase sm:px-4"
        style={{ backgroundColor: color, color: readableTextColor(color) }}
      >
        {shortLabel ? (
          <>
            <span className="truncate sm:hidden">{shortLabel}</span>
            <span className="hidden truncate sm:inline">{label}</span>
          </>
        ) : (
          <span className="truncate">{label}</span>
        )}
        <ChevronRight
          aria-hidden="true"
          className="size-3.5 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5"
        />
      </div>
      <div className="px-3 py-2.5 sm:px-4 sm:py-3">
        <p className="text-2xl leading-none font-bold text-foreground tabular-nums sm:text-3xl">
          {value}
        </p>
        <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
      </div>
    </Link>
  );
}

function AttentionBar({
  label,
  value,
  max,
  color,
  href,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      title={`Ver processos: ${label.toLowerCase()}`}
      className="flex items-center gap-2 rounded-md px-1 py-0.5 no-underline transition-colors hover:bg-muted/60"
    >
      <span className="w-24 shrink-0 truncate text-xs text-muted-foreground">
        {label}
      </span>
      <span className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
        <span
          className="block h-full rounded-full"
          style={{ backgroundColor: color, width: `${(value / max) * 100}%` }}
        />
      </span>
      <span className="w-5 text-right text-xs font-semibold text-foreground tabular-nums">
        {value}
      </span>
    </Link>
  );
}

export default function DashboardPage() {
  const { areas, processes, actions, statuses, dimensionsCatalog, updatedAt } =
    usePanorama();
  const [includeStructuring, setIncludeStructuring] = useState(false);
  // Status em destaque, compartilhado entre o gráfico e a lista ao lado.
  const [activeStatus, setActiveStatus] = useState<string | null>(null);
  // Área aberta na matriz, mostrando os processos vinculados.
  const [expandedArea, setExpandedArea] = useState<string | null>(null);
  const [actionDialog, setActionDialog] = useState<
    { action: Action | null; processId?: string; areaId?: string } | null
  >(null);

  const total = processes.length;
  const statusIds = useMemo(
    () =>
      catalogIds(
        statuses.map((status) => status.id),
        processes.map((process) => process.status),
      ),
    [processes, statuses],
  );

  const counts: Record<string, number> = {};
  for (const statusId of statusIds) counts[statusId] = 0;
  for (const process of processes) {
    counts[process.status] = (counts[process.status] ?? 0) + 1;
  }

  const critico = statusInfo("critico", statuses);
  const alerta = statusInfo("alerta", statuses);
  const estruturando = statusInfo("estruturando", statuses);
  const funcionando = statusInfo("funcionando", statuses);

  const areaById = new Map(areas.map((area) => [area.id, area]));
  const processById = new Map(processes.map((process) => [process.id, process]));

  const areaRows = areas.map((area) => {
    const areaProcesses = processes.filter(
      (process) => process.areaId === area.id,
    );
    const byStatus: Record<string, number> = {};
    for (const process of areaProcesses) {
      byStatus[process.status] = (byStatus[process.status] ?? 0) + 1;
    }
    return {
      area,
      total: areaProcesses.length,
      byStatus,
      critico: byStatus[critico.id] ?? 0,
      alerta: byStatus[alerta.id] ?? 0,
      estruturando: byStatus[estruturando.id] ?? 0,
    };
  });

  // Todas as macro-áreas aparecem (inclusive as zeradas), na ordem cadastrada.
  const attentionRows = areaRows;
  const maxAttention = Math.max(
    1,
    ...attentionRows.map((row) =>
      Math.max(row.critico, row.alerta, includeStructuring ? row.estruturando : 0),
    ),
  );

  // Ideia 8: críticos/em alerta que ainda não têm nenhuma ação no plano.
  const processesWithAction = new Set(actions.map((action) => action.processId));
  const actionsByProcess = new Map<string, number>();
  for (const action of actions) {
    actionsByProcess.set(
      action.processId,
      (actionsByProcess.get(action.processId) ?? 0) + 1,
    );
  }
  const withoutAction = processes
    .filter(
      (process) =>
        (process.status === critico.id || process.status === alerta.id) &&
        !processesWithAction.has(process.id),
    )
    .sort((a, b) =>
      a.status === b.status ? a.name.localeCompare(b.name) : a.status === critico.id ? -1 : 1,
    );

  // Ideia 9: ações em aberto com prazo, das mais urgentes para as mais distantes.
  const today = todayISO();
  // Etapas em aberto entram na lista com o próprio prazo.
  const openWithDeadline = actions
    .filter((action) => action.status !== "concluida")
    .flatMap((action) => [
      {
        key: action.id,
        action,
        title: action.action || action.problem,
        responsible: formatResponsibles(action.responsibles),
        dueDate: action.dueDate,
      },
      ...action.steps
        .filter((step) => !step.done)
        .map((step) => ({
          key: `${action.id}:${step.id}`,
          action,
          title: `Etapa: ${step.title}`,
          responsible: formatResponsibles(stepResponsibles(step, action)),
          dueDate: step.dueDate,
        })),
    ])
    .filter((item) => item.dueDate)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const overdue = openWithDeadline.filter(
    (item) => daysUntil(item.dueDate, today) < 0,
  ).length;
  const deadlines = openWithDeadline.slice(0, DEADLINE_LIMIT);

  // Status exibido: "Atrasada" vem do prazo vencido, como no Plano de Ação.
  const effectiveCounts = countByEffectiveStatus(actions, today);
  const actionCounts = {
    pendente: effectiveCounts.pendente,
    andamento: effectiveCounts["em-andamento"],
    concluida: effectiveCounts.concluida,
    atrasada: effectiveCounts.atrasada,
  };
  const averageProgress = actions.length
    ? Math.round(
        actions.reduce((sum, action) => sum + action.progress, 0) /
          actions.length,
      )
    : 0;

  const hasUpdate = updatedAt && !updatedAt.startsWith("1970");

  // Regras em lib/panorama/insights.tsx (ordenadas por gravidade). Os alertas
  // vermelhos no topo já listam os processos sem ação e as etapas vencidas,
  // então não repete aqui.
  const insights = computeInsights({
    areas,
    processes,
    actions,
    statuses,
    dimensionsCatalog,
    today,
  }).filter((insight) => insight.key !== "uncovered" && insight.key !== "late-steps");

  const INSIGHT_TONE: Record<InsightTone, string> = {
    good: "bg-emerald-500",
    warn: "bg-amber-500",
    bad: "bg-destructive",
    info: "bg-sky-500",
  };

  return (
    <PanoramaShell
      title="Dashboard"
      titleHidden
    >
      {withoutAction.length > 0 ? (
        <section
          aria-labelledby="dashboard-alert-title"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 sm:p-4"
        >
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <h2
                id="dashboard-alert-title"
                className="text-sm font-bold text-destructive"
              >
                {withoutAction.length}{" "}
                {pluralize(withoutAction.length, "processo", "processos")} em{" "}
                {critico.label.toLowerCase()} ou {alerta.label.toLowerCase()} sem
                ação no Plano de Ação
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Clique em um processo para criar a ação já vinculada a ele.
              </p>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {withoutAction.slice(0, ALERT_LIMIT).map((process) => (
                  <li key={process.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setActionDialog({
                          action: null,
                          processId: process.id,
                          areaId: process.areaId,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs font-semibold transition-colors hover:border-destructive/40 hover:bg-destructive/5"
                    >
                      <StatusIcon status={process.status} size="sm" />
                      {process.name}
                      <span className="text-muted-foreground font-normal">
                        · {areaById.get(process.areaId)?.name ?? "—"}
                      </span>
                      <Plus className="size-3.5 text-destructive" />
                    </button>
                  </li>
                ))}
                {withoutAction.length > ALERT_LIMIT ? (
                  <li className="self-center text-xs text-muted-foreground">
                    e mais {withoutAction.length - ALERT_LIMIT}
                  </li>
                ) : null}
              </ul>
            </div>
          </div>
        </section>
      ) : null}

      <StepsAlert
        actions={actions}
        today={today}
        onOpenAction={(action) => setActionDialog({ action })}
      />

      {/* 2 por linha no celular, 4 no desktop; cada cartão abre o Panorama filtrado. */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <KpiCard
          label="Processos mapeados"
          shortLabel="Mapeados"
          value={total}
          hint={`${areas.length} ${pluralize(areas.length, "macro-área", "macro-áreas")}`}
          color="#1d4ed8"
          href="/user/panorama"
        />
        <KpiCard
          label={funcionando.label}
          value={counts[funcionando.id] ?? 0}
          hint={`${formatPercent(percent(counts[funcionando.id] ?? 0, total))} do total`}
          color={funcionando.hex}
          href={`/user/panorama?status=${funcionando.id}`}
        />
        <KpiCard
          label={alerta.label}
          value={counts[alerta.id] ?? 0}
          hint={`+ ${counts[estruturando.id] ?? 0} em estruturação`}
          color={alerta.hex}
          href={`/user/panorama?status=${alerta.id}`}
        />
        <KpiCard
          label={critico.label}
          value={counts[critico.id] ?? 0}
          hint="Prioridade imediata"
          color={critico.hex}
          href={`/user/panorama?status=${critico.id}`}
        />
      </div>

      {insights.length > 0 ? (
        <section
          aria-labelledby="dashboard-insights-title"
          className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10"
        >
          <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
            <Lightbulb className="size-4 text-amber-500" />
            <h2 id="dashboard-insights-title" className="text-sm font-bold">
              Principais insights
            </h2>
            {hasUpdate ? (
              <span className="ml-auto text-xs text-muted-foreground">
                Atualizado em {formatDateTime(updatedAt)}
              </span>
            ) : null}
          </header>
          {/* Itens com largura mínima que crescem para ocupar a linha: a última
              linha nunca fica com célula vazia. As linhas divisórias vêm de cada
              item (borda em cima e à esquerda, deslocada 1px e cortada na borda
              do cartão), então fecham certinho com qualquer quantidade. */}
          <ul className="flex flex-wrap overflow-hidden">
            {insights.map((insight) => (
              <li
                key={insight.key}
                className="-mt-px -ml-px flex min-w-0 grow basis-full items-start gap-2.5 border-t border-l border-border px-4 py-3 sm:basis-[26rem]"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    INSIGHT_TONE[insight.tone],
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">{insight.text}</p>
                  {insight.actions?.map((action) => {
                    const title = action.action || action.problem;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        title={title}
                        onClick={() => setActionDialog({ action })}
                        className="mt-1 flex max-w-full items-center gap-1 text-left text-xs font-semibold text-primary hover:underline"
                      >
                        <span className="truncate">
                          Ver ação {action.id}
                          {title ? `: ${title}` : ""}
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    );
                  })}
                  {insight.createAction && insight.cta ? (
                    <button
                      type="button"
                      onClick={() =>
                        setActionDialog({
                          action: null,
                          processId: insight.createAction?.processId,
                          areaId: insight.createAction?.areaId,
                        })
                      }
                      className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                    >
                      <Plus className="size-3.5" />
                      {insight.cta}
                    </button>
                  ) : insight.href && insight.cta ? (
                    <Link
                      href={insight.href}
                      className="mt-1 inline-block text-xs font-semibold text-primary no-underline hover:underline"
                    >
                      {insight.cta} →
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Colunas com a mesma altura: sem buraco embaixo do cartão menor. */}
      <div className="grid gap-4 *:min-w-0 xl:grid-cols-2">
        <section className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-bold">Status dos processos</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Proporção consolidada por estágio de maturidade operacional
              </p>
            </div>
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold tabular-nums">
              Total: {total}
            </span>
          </header>

          <div className="grid items-center gap-5 p-4 md:grid-cols-[auto_1fr]">
            <div className="flex justify-center">
              <Donut
                segments={statusIds.map((statusId) => {
                  const info = statusInfo(statusId, statuses);
                  return {
                    label: info.label,
                    value: counts[statusId] ?? 0,
                    color: info.hex,
                  };
                })}
                size={190}
                thickness={34}
                centerLabel={total}
                centerSub="processos"
                activeLabel={activeStatus}
                onActiveChange={setActiveStatus}
              />
            </div>

            <ul
              className="flex min-w-0 flex-col gap-2"
              onPointerLeave={() => setActiveStatus(null)}
            >
              {statusIds.map((statusId) => {
                const info = statusInfo(statusId, statuses);
                const count = counts[statusId] ?? 0;
                const isActive = activeStatus === info.label;
                return (
                  <li key={statusId}>
                    <Link
                      href={`/user/panorama?status=${statusId}`}
                      // Passar o mouse/focar destaca a mesma fatia no gráfico.
                      onPointerEnter={() =>
                        setActiveStatus(count > 0 ? info.label : null)
                      }
                      onFocus={() => setActiveStatus(count > 0 ? info.label : null)}
                      onBlur={() => setActiveStatus(null)}
                      className={cn(
                        "flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 no-underline transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                        isActive
                          ? "border-foreground/20 bg-muted/60 shadow-xs"
                          : "border-border",
                        count === 0 && "opacity-60",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="size-3.5 shrink-0 rounded-[4px]"
                        style={{ backgroundColor: info.hex }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-tight font-bold text-foreground">
                          {info.label}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                          {info.description}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-foreground tabular-nums">
                        <strong className="text-base">{count}</strong>{" "}
                        <span className="text-xs font-semibold text-muted-foreground">
                          ({formatPercent(percent(count, total))})
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-border px-4 py-2.5 text-xs">
            {statusIds.map((statusId) => {
              const info = statusInfo(statusId, statuses);
              return (
                <span key={statusId} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-[3px]"
                    style={{ backgroundColor: info.hex }}
                  />
                  {info.label}
                </span>
              );
            })}
          </div>
        </section>

        {/* Coluna direita: as duas visões por área, uma sob a outra, para
            acompanhar a altura do cartão de status (sem buraco embaixo). */}
        <div className="flex flex-col gap-4">
          <section className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-bold">Processos por área</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Composição de status de cada macro-área
                </p>
              </div>
            </header>

            {/* Uma barra empilhada por área: a mistura de status fica visível de
                relance, sem comparar colunas de números (e sem rolagem lateral). */}
            <ul className="flex flex-col gap-4 p-4">
              {[
                ...areaRows.map((row) => ({
                  key: row.area.id,
                  name: row.area.name,
                  color: row.area.color as string | undefined,
                  href: `/user/plano-de-acao?area=${encodeURIComponent(row.area.id)}`,
                  total: row.total,
                  byStatus: row.byStatus,
                })),
                {
                  key: "__total__",
                  name: "Total geral",
                  color: undefined,
                  href: undefined,
                  total,
                  byStatus: counts,
                },
              ].map((row) => {
                const parts = statusIds
                  .map((statusId) => ({
                    statusId,
                    info: statusInfo(statusId, statuses),
                    count: row.byStatus[statusId] ?? 0,
                  }))
                  .filter((part) => part.count > 0);
                const isTotal = row.key === "__total__";
                return (
                  <li
                    key={row.key}
                    className={cn(isTotal && "border-t border-border pt-4")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {row.href ? (
                        <Link
                          href={row.href}
                          title={`Ver ações de ${row.name} no Plano de Ação`}
                          className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground no-underline hover:underline"
                        >
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-sm"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="truncate">{row.name}</span>
                        </Link>
                      ) : (
                        <span className="text-sm font-bold">{row.name}</span>
                      )}
                      {isTotal || row.total === 0 ? (
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          <strong className="text-sm text-foreground">
                            {row.total}
                          </strong>{" "}
                          {pluralize(row.total, "processo", "processos")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={expandedArea === row.key}
                          aria-controls={`area-processes-${row.key}`}
                          aria-label={`${expandedArea === row.key ? "Ocultar" : "Ver"} ${row.total} ${pluralize(row.total, "processo", "processos")} de ${row.name}`}
                          onClick={() =>
                            setExpandedArea((current) =>
                              current === row.key ? null : row.key,
                            )
                          }
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums transition-colors hover:bg-muted hover:text-foreground aria-expanded:bg-muted"
                        >
                          <strong className="text-sm text-foreground">
                            {row.total}
                          </strong>
                          {pluralize(row.total, "processo", "processos")}
                          <ChevronDown
                            aria-hidden="true"
                            className={cn(
                              "size-3.5 transition-transform",
                              expandedArea === row.key && "rotate-180",
                            )}
                          />
                        </button>
                      )}
                    </div>

                    <div
                      role="img"
                      aria-label={`${row.name}: ${
                        parts.length
                          ? parts
                              .map((part) => `${part.info.label} ${part.count}`)
                              .join(", ")
                          : "nenhum processo"
                      }`}
                      className="mt-1.5 flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted"
                    >
                      {parts.map((part) => (
                        <span
                          key={part.statusId}
                          title={`${part.info.label}: ${part.count} (${formatPercent(percent(part.count, row.total))})`}
                          className="h-full first:rounded-l-full last:rounded-r-full"
                          style={{
                            backgroundColor: part.info.hex,
                            width: `${(part.count / row.total) * 100}%`,
                          }}
                        />
                      ))}
                    </div>

                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                      {parts.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          Nenhum processo cadastrado
                        </span>
                      ) : (
                        parts.map((part) => (
                          <span
                            key={part.statusId}
                            className="flex items-center gap-1.5 text-xs text-muted-foreground"
                          >
                            <span
                              aria-hidden="true"
                              className="size-2 rounded-full"
                              style={{ backgroundColor: part.info.hex }}
                            />
                            {part.info.label}
                            <strong className="text-foreground tabular-nums">
                              {part.count}
                            </strong>
                          </span>
                        ))
                      )}
                    </div>

                    {expandedArea === row.key ? (
                      <ul
                        id={`area-processes-${row.key}`}
                        className="mt-2 flex flex-col gap-1 rounded-lg bg-muted/40 p-1.5"
                      >
                        {processes
                          .filter((process) => process.areaId === row.key)
                          .map((process) => {
                            const info = statusInfo(process.status, statuses);
                            const actionCount = actionsByProcess.get(process.id) ?? 0;
                            return (
                              <li
                                key={process.id}
                                className="flex items-center gap-2 rounded-md bg-card px-2 py-1.5 ring-1 ring-foreground/5"
                              >
                                <StatusIcon status={process.status} size="sm" />
                                <span className="min-w-0 flex-1 truncate text-sm font-medium">
                                  {process.name}
                                </span>
                                <span
                                  className="shrink-0 text-xs font-semibold"
                                  style={{ color: info.hex }}
                                >
                                  {info.label}
                                </span>
                                {actionCount > 0 ? (
                                  <Link
                                    href={`/user/plano-de-acao?area=${encodeURIComponent(process.areaId)}&process=${encodeURIComponent(process.id)}`}
                                    title={`${actionCount} ${pluralize(actionCount, "ação", "ações")} — ver no Plano de Ação`}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-primary/25 bg-primary/5 px-1.5 py-0.5 text-xs font-semibold text-primary no-underline tabular-nums hover:bg-primary/10"
                                  >
                                    <ListChecks className="size-3.5" />
                                    {actionCount}
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActionDialog({
                                        action: null,
                                        processId: process.id,
                                        areaId: process.areaId,
                                      })
                                    }
                                    title="Nenhuma ação — clique para criar"
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-dashed border-border px-1.5 py-0.5 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary"
                                  >
                                    <ListChecks className="size-3.5" />0
                                  </button>
                                )}
                              </li>
                            );
                          })}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="flex-1 overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <div>
                <h2 className="text-sm font-bold">Pontos de atenção por área</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {critico.label} e {alerta.label.toLowerCase()} por macro-área
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                <Switch
                  checked={includeStructuring}
                  onCheckedChange={setIncludeStructuring}
                />
                Incluir {estruturando.label.toLowerCase()}
              </label>
            </header>

            <div className="flex flex-col gap-3 p-4">
              {attentionRows.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Nenhuma área cadastrada.
                </p>
              ) : (
                attentionRows.map((row) => (
                  <div key={row.area.id}>
                    <Link
                      href={`/user/plano-de-acao?area=${encodeURIComponent(row.area.id)}`}
                      title={`Ver ações de ${row.area.name} no Plano de Ação`}
                      className="inline-flex items-center gap-1.5 text-sm font-bold text-foreground no-underline hover:underline"
                    >
                      <span
                        aria-hidden="true"
                        className="size-2.5 rounded-sm"
                        style={{ backgroundColor: row.area.color }}
                      />
                      {row.area.name}
                    </Link>
                    <div className="mt-1 flex flex-col gap-0.5">
                      <AttentionBar
                        label={critico.label}
                        value={row.critico}
                        max={maxAttention}
                        color={critico.hex}
                        href={`/user/panorama?status=${critico.id}`}
                      />
                      <AttentionBar
                        label={alerta.label}
                        value={row.alerta}
                        max={maxAttention}
                        color={alerta.hex}
                        href={`/user/panorama?status=${alerta.id}`}
                      />
                      {includeStructuring ? (
                        <AttentionBar
                          label={estruturando.label}
                          value={row.estruturando}
                          max={maxAttention}
                          color={estruturando.hex}
                          href={`/user/panorama?status=${estruturando.id}`}
                        />
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1.1fr_1fr]">
        <section className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <ClipboardList className="size-4" />
              Acompanhamento do Plano de Ação
            </h2>
            <Link
              href="/user/plano-de-acao"
              className="rounded-md border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground no-underline transition-colors hover:bg-muted"
            >
              Gerenciar Plano de Ação →
            </Link>
          </header>

          <div className="p-4">
            {/* Mesmos selos do Plano de Ação; cada um abre a lista filtrada. */}
            <ul aria-label="Ações por status" className="flex flex-wrap gap-2">
              {(
                [
                  { label: "Pendentes", value: actionCounts.pendente, variant: "default", status: "pendente" },
                  { label: "Em andamento", value: actionCounts.andamento, variant: "info", status: "em-andamento" },
                  { label: "Concluídas", value: actionCounts.concluida, variant: "success", status: "concluida" },
                  { label: "Atrasadas", value: actionCounts.atrasada, variant: "error", status: "atrasada" },
                ] as const
              ).map((item) => (
                <li key={item.status}>
                  <Link
                    href={`/user/plano-de-acao?status=${item.status}`}
                    className="rounded-4xl no-underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <Status
                      variant={item.variant}
                      className="py-1.5 text-sm transition-[filter] hover:brightness-95"
                    >
                      <StatusIndicator
                        className={cn(
                          !(item.variant === "error" && item.value > 0) &&
                            "before:hidden",
                        )}
                      />
                      <StatusLabel>
                        {item.label}{" "}
                        <strong className="font-bold tabular-nums">
                          {item.value}
                        </strong>
                      </StatusLabel>
                    </Status>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <span>Avanço médio do Plano de Ação</span>
                <span className="tabular-nums">{averageProgress}%</span>
              </div>
              <div
                role="progressbar"
                aria-label="Avanço médio do Plano de Ação"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={averageProgress}
                className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full rounded-full bg-navy transition-[width]"
                  style={{ width: `${averageProgress}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {actions.length}{" "}
                {pluralize(actions.length, "ação cadastrada", "ações cadastradas")}
              </p>
            </div>

            <ActionStepsOverview
              actions={actions}
              today={today}
              onOpenAction={(action) => setActionDialog({ action })}
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-bold">
              <CalendarClock className="size-4" />
              Próximos prazos
            </h2>
            {overdue > 0 ? (
              <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
                {overdue} {pluralize(overdue, "vencida", "vencidas")}
              </span>
            ) : null}
          </header>

          {deadlines.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              Nenhuma ação em aberto com prazo definido.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {deadlines.map(({ key, action, title, responsible, dueDate }) => {
                const days = daysUntil(dueDate, today);
                const process = processById.get(action.processId);
                return (
                  <li key={key}>
                    <button
                      type="button"
                      onClick={() => setActionDialog({ action })}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5 text-sm">
                          <span className="shrink-0 font-semibold whitespace-nowrap text-primary">
                            {action.id}
                          </span>
                          <span className="truncate">
                            {title}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {process?.name ?? "—"}
                          {responsible ? ` · ${responsible}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-xs font-semibold tabular-nums">
                          {formatDate(dueDate)}
                        </span>
                        <span
                          className={cn(
                            "block text-xs",
                            days < 0
                              ? "font-semibold text-destructive"
                              : days <= 3
                                ? "font-semibold text-amber-600"
                                : "text-muted-foreground",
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
          )}
        </section>
      </div>

      <ActionDialog
        open={actionDialog !== null}
        onOpenChange={(open) => {
          if (!open) setActionDialog(null);
        }}
        action={actionDialog?.action ?? null}
        defaultProcessId={actionDialog?.processId}
        defaultAreaId={actionDialog?.areaId}
      />
    </PanoramaShell>
  );
}
