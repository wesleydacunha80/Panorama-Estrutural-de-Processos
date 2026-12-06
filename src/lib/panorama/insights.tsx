import type { ReactNode } from "react";
import { dimensionInfo, statusInfo } from "@/lib/panorama/lookup";
import { formatPercent, percent, pluralize } from "@/lib/panorama/format";
import { isStepLate } from "@/lib/panorama/steps";
import { formatResponsibles, stepResponsibles } from "@/lib/panorama/responsibles";
import { isActionOverdue } from "@/lib/panorama/action-status";
import type {
  Action,
  Area,
  OperationalStatus,
  Process,
  SupportDimension,
} from "@/lib/panorama/types";

export type InsightTone = "bad" | "warn" | "info" | "good";

export type Insight = {
  key: string;
  tone: InsightTone;
  text: ReactNode;
  /** Link de "saiba mais"/"ver". */
  href?: string;
  cta?: string;
  /** Ação rápida: criar uma ação já vinculada ao processo. */
  createAction?: { processId: string; areaId: string };
  /** Ações de que o insight trata: cada uma vira um botão que abre a ação. */
  actions?: Action[];
};

const TONE_ORDER: Record<InsightTone, number> = {
  bad: 0,
  warn: 1,
  info: 2,
  good: 3,
};

/** Recomendação por dimensão (ids padrão do catálogo). */
const DIMENSION_FOCUS: Record<string, string> = {
  pe: "capacitação e rotina da equipe",
  pr: "revisão do fluxo e padronização",
  t: "sistemas e automações",
};

const MAX_INSIGHTS = 9;
/** Botões de ação por insight; o restante fica no link para o plano. */
const MAX_ACTION_LINKS = 3;

/** " · responsável: Ana" / " · responsáveis: Ana, Bruno" (vazio sem ninguém). */
function ownerLabel(names: readonly string[]) {
  if (!names.length) return "";
  return ` · ${names.length > 1 ? "responsáveis" : "responsável"}: ${formatResponsibles(names)}`;
}
const STALE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

function daysBetween(fromIso: string, toIso: string) {
  return Math.round(
    (Date.parse(`${toIso.slice(0, 10)}T00:00:00`) -
      Date.parse(`${fromIso.slice(0, 10)}T00:00:00`)) /
      DAY,
  );
}

/** "A, B e C" (com "e mais N" quando passa do limite). */
function listNames(names: string[], limit = 3) {
  const shown = names.slice(0, limit);
  const rest = names.length - shown.length;
  const head =
    shown.length > 1
      ? `${shown.slice(0, -1).join(", ")} e ${shown.at(-1)}`
      : (shown[0] ?? "");
  return rest > 0 ? `${shown.join(", ")} e mais ${rest}` : head;
}

const isOpen = (action: Action) => action.status !== "concluida";

export function computeInsights({
  areas,
  processes,
  actions,
  statuses,
  dimensionsCatalog,
  today,
}: {
  areas: Area[];
  processes: Process[];
  actions: Action[];
  statuses: OperationalStatus[];
  dimensionsCatalog: SupportDimension[];
  today: string;
}): Insight[] {
  const insights: Insight[] = [];
  if (processes.length === 0) return insights;

  const critico = statusInfo("critico", statuses);
  const alerta = statusInfo("alerta", statuses);
  const funcionando = statusInfo("funcionando", statuses);
  const areaName = (id: string) => areas.find((a) => a.id === id)?.name ?? "—";
  const processName = (id: string) =>
    processes.find((p) => p.id === id)?.name ?? "—";

  const attention = processes.filter(
    (p) => p.status === critico.id || p.status === alerta.id,
  );
  const withAction = new Set(actions.map((a) => a.processId));
  const openActions = actions.filter(isOpen);

  // 1. Processos em atenção sem nenhuma ação (cita quais).
  const uncovered = attention
    .filter((p) => !withAction.has(p.id))
    .sort((a, b) => (a.status === critico.id ? -1 : 0) - (b.status === critico.id ? -1 : 0));
  if (uncovered.length === 1) {
    const [p] = uncovered;
    insights.push({
      key: "uncovered",
      tone: "bad",
      text: (
        <>
          <strong>{p.name}</strong> ({areaName(p.areaId)}) está com status{" "}
          <strong>{statusInfo(p.status, statuses).label}</strong> e não tem
          nenhuma ação no Plano de Ação.
        </>
      ),
      cta: "Criar ação",
      createAction: { processId: p.id, areaId: p.areaId },
    });
  } else if (uncovered.length > 1) {
    insights.push({
      key: "uncovered",
      tone: "bad",
      text: (
        <>
          <strong>{uncovered.length}</strong> processos com status{" "}
          {critico.label} ou {alerta.label} sem nenhuma ação:{" "}
          <strong>{listNames(uncovered.map((p) => p.name))}</strong>.
        </>
      ),
      cta: `Criar ação para ${uncovered[0].name}`,
      createAction: {
        processId: uncovered[0].id,
        areaId: uncovered[0].areaId,
      },
    });
  }

  // 2. Ações atrasadas: a mesma regra do filtro ?status=atrasada (prazo vencido).
  const overdue = openActions
    .filter((a) => isActionOverdue(a, today))
    .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));
  if (overdue.length > 0) {
    const first = overdue[0];
    const late = first.dueDate ? -daysBetween(today, first.dueDate) : 0;
    insights.push({
      key: "overdue",
      tone: "bad",
      text:
        overdue.length === 1 ? (
          <>
            <strong>{first.id}</strong> ({processName(first.processId)})
            {late > 0 ? (
              <>
                {" "}
                passou do prazo há <strong>{late}</strong>{" "}
                {pluralize(late, "dia", "dias")}
              </>
            ) : (
              " está atrasada"
            )}
            {ownerLabel(first.responsibles)}.
          </>
        ) : (
          <>
            <strong>{overdue.length}</strong> ações passaram do prazo:{" "}
            <strong>{listNames(overdue.map((a) => a.id))}</strong>.
          </>
        ),
      href: "/user/plano-de-acao?status=atrasada",
      cta: "Ver atrasadas",
    });
  }

  // 2b. Etapas vencidas (mesmo que a ação ainda esteja no prazo).
  const openSteps = openActions
    .flatMap((a) =>
      a.steps
        .filter((step) => !step.done)
        .map((step) => ({
          action: a,
          step,
          owners: stepResponsibles(step, a),
        })),
    )
    .sort((x, y) => x.step.dueDate.localeCompare(y.step.dueDate));
  const stepNames = (rows: typeof openSteps) =>
    listNames(rows.map(({ action, step }) => `${step.title} (${action.id})`));
  /** Ações do insight, sem repetir; passando do limite, inclui o link para o plano. */
  const actionLinks = (list: Action[]): Pick<Insight, "actions" | "href" | "cta"> => {
    const unique = [...new Set(list)];
    const rest = unique.length - MAX_ACTION_LINKS;
    return {
      actions: unique.slice(0, MAX_ACTION_LINKS),
      ...(rest > 0
        ? { href: "/user/plano-de-acao", cta: `Mais ${rest} no plano de ação` }
        : {}),
    };
  };

  const lateSteps = openSteps.filter(({ step }) => isStepLate(step, today));
  if (lateSteps.length > 0) {
    const [first] = lateSteps;
    const late = -daysBetween(today, first.step.dueDate);
    insights.push({
      key: "late-steps",
      tone: "bad",
      text:
        lateSteps.length === 1 ? (
          <>
            A etapa <strong>{first.step.title}</strong> ({first.action.id}) passou do
            prazo há <strong>{late}</strong> {pluralize(late, "dia", "dias")}
            {ownerLabel(first.owners)}.
          </>
        ) : (
          <>
            <strong>{lateSteps.length}</strong> etapas passaram do prazo:{" "}
            <strong>{stepNames(lateSteps)}</strong>.
          </>
        ),
      ...actionLinks(lateSteps.map(({ action }) => action)),
    });
  }

  // 3. Área com proporção de atenção acima da média geral.
  const areaStats = areas
    .map((area) => {
      const list = processes.filter((p) => p.areaId === area.id);
      const hot = list.filter(
        (p) => p.status === critico.id || p.status === alerta.id,
      );
      return { area, total: list.length, hot: hot.length };
    })
    .filter((row) => row.total > 0);
  const overallRate = percent(attention.length, processes.length);
  const hotAreas = areaStats.filter((row) => row.hot > 0);
  if (hotAreas.length > 0 && areaStats.length > 1) {
    const worst = [...hotAreas].sort(
      (a, b) => b.hot / b.total - a.hot / a.total || b.hot - a.hot,
    )[0];
    const rate = percent(worst.hot, worst.total);
    insights.push({
      key: "area",
      tone: rate >= 50 ? "bad" : "warn",
      text:
        hotAreas.length === 1 ? (
          <>
            <strong>{worst.area.name}</strong> é a única área com pontos de
            atenção ({worst.hot}{" "}
            {pluralize(worst.hot, "processo", "processos")} de {worst.total}).
          </>
        ) : (
          <>
            <strong>{worst.area.name}</strong> tem{" "}
            <strong>{formatPercent(rate)}</strong> dos processos em atenção,
            acima da média geral de {formatPercent(overallRate)}.
          </>
        ),
      href: `/user/plano-de-acao?area=${encodeURIComponent(worst.area.id)}`,
      cta: "Ver ações da área",
    });
  }

  // 4. Ações atrasando: avanço bem abaixo do tempo já decorrido do prazo.
  const behind = openActions
    .filter((a) => a.startDate && a.dueDate && !overdue.includes(a))
    .map((a) => {
      const span = daysBetween(a.startDate, a.dueDate);
      const elapsed = daysBetween(a.startDate, today);
      const expected = span > 0 ? Math.min(100, (elapsed / span) * 100) : 0;
      return { action: a, expected, gap: expected - (a.progress || 0) };
    })
    .filter((row) => row.expected >= 25 && row.gap >= 30)
    .sort((a, b) => b.gap - a.gap);
  if (behind.length > 0) {
    const { action, expected } = behind[0];
    insights.push({
      key: "behind",
      tone: "warn",
      text: (
        <>
          <strong>{action.id}</strong> está em{" "}
          <strong>{Math.round(action.progress || 0)}%</strong> com{" "}
          {Math.round(expected)}% do prazo já decorrido
          {behind.length > 1 ? (
            <>
              {" "}
              (e mais {behind.length - 1}{" "}
              {pluralize(behind.length - 1, "ação", "ações")} nessa situação)
            </>
          ) : null}
          .
        </>
      ),
      actions: [action],
      href: `/user/plano-de-acao?area=${encodeURIComponent(action.areaId)}&process=${encodeURIComponent(action.processId)}`,
      cta: "Ver no plano",
    });
  }

  // 5. Prioridade alta que ainda não começou.
  const highIdle = openActions.filter(
    (a) => a.priority === "alta" && a.status === "pendente" && !a.progress,
  );
  if (highIdle.length > 0) {
    insights.push({
      key: "high-idle",
      tone: "warn",
      text: (
        <>
          <strong>{highIdle.length}</strong>{" "}
          {pluralize(highIdle.length, "ação", "ações")} de prioridade alta{" "}
          {pluralize(highIdle.length, "ainda não começou", "ainda não começaram")}
          : <strong>{listNames(highIdle.map((a) => a.id))}</strong>.
        </>
      ),
      // Botões para as primeiras; o link leva a todas as pendentes.
      actions: actionLinks(highIdle).actions,
      href: "/user/plano-de-acao?status=pendente",
      cta: "Ver pendentes",
    });
  }

  // 6. Concentração de ações em aberto num único responsável.
  let overloadedOwner = "";
  if (openActions.length >= 4) {
    const byOwner = new Map<string, number>();
    for (const a of openActions) {
      for (const owner of a.responsibles) {
        byOwner.set(owner, (byOwner.get(owner) ?? 0) + 1);
      }
    }
    const top = [...byOwner.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] / openActions.length >= 0.5) {
      overloadedOwner = top[0];
      insights.push({
        key: "owner",
        tone: "warn",
        text: (
          <>
            <strong>{top[0]}</strong> responde por{" "}
            <strong>
              {top[1]} de {openActions.length}
            </strong>{" "}
            ações em aberto ({formatPercent(percent(top[1], openActions.length))}
            ): risco de sobrecarga.
          </>
        ),
      });
    }
  }

  // 6b. Concentração de etapas em aberto num único responsável (se já não foi citado acima).
  if (openSteps.length >= 4) {
    const byOwner = new Map<string, number>();
    for (const { owners } of openSteps) {
      for (const owner of owners) byOwner.set(owner, (byOwner.get(owner) ?? 0) + 1);
    }
    const top = [...byOwner.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[0] !== overloadedOwner && top[1] / openSteps.length >= 0.5) {
      insights.push({
        key: "steps-owner",
        tone: "warn",
        text: (
          <>
            <strong>{top[0]}</strong> responde por{" "}
            <strong>
              {top[1]} de {openSteps.length}
            </strong>{" "}
            etapas em aberto ({formatPercent(percent(top[1], openSteps.length))}): risco
            de sobrecarga.
          </>
        ),
        ...actionLinks(
          openSteps.filter(({ owners }) => owners.includes(top[0])).map(({ action }) => action),
        ),
      });
    }
  }

  // 7. Prazos da próxima semana.
  const dueSoon = openActions.filter((a) => {
    if (!a.dueDate || overdue.includes(a)) return false;
    const days = daysBetween(today, a.dueDate);
    return days >= 0 && days <= 7;
  });
  if (dueSoon.length > 0) {
    insights.push({
      key: "due-soon",
      tone: "info",
      text: (
        <>
          <strong>{dueSoon.length}</strong>{" "}
          {pluralize(dueSoon.length, "ação vence", "ações vencem")} nos próximos
          7 dias: <strong>{listNames(dueSoon.map((a) => a.id))}</strong>.
        </>
      ),
      ...actionLinks(dueSoon),
    });
  }

  // 7b. Etapas que vencem na próxima semana.
  const stepsDueSoon = openSteps.filter(({ step }) => {
    const days = daysBetween(today, step.dueDate);
    return days >= 0 && days <= 7;
  });
  if (stepsDueSoon.length > 0) {
    insights.push({
      key: "steps-due-soon",
      tone: "info",
      text: (
        <>
          <strong>{stepsDueSoon.length}</strong>{" "}
          {pluralize(stepsDueSoon.length, "etapa vence", "etapas vencem")} nos próximos
          7 dias: <strong>{stepNames(stepsDueSoon)}</strong>.
        </>
      ),
      ...actionLinks(stepsDueSoon.map(({ action }) => action)),
    });
  }

  // 8. Causa provável: dimensões que mais se repetem nos processos em atenção.
  if (attention.length > 0) {
    const counts = new Map<string, number>();
    for (const p of attention) {
      for (const d of p.dimensions) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    const max = Math.max(0, ...counts.values());
    if (max > 0) {
      const ids = [...counts.entries()]
        .filter(([, count]) => count === max)
        .map(([id]) => id);
      // Se todas as dimensões empatam, não há uma causa que se destaque.
      if (ids.length < dimensionsCatalog.length || dimensionsCatalog.length === 0) {
        const labels = ids.map((id) => dimensionInfo(id, dimensionsCatalog).label);
        const focus = ids
          .map((id) => DIMENSION_FOCUS[id])
          .filter(Boolean) as string[];
        // "Causa mais comum: Processo, marcada em 13 de 14 processos em atenção"
        // (o nome da dimensão não se confunde com a contagem de processos).
        const where =
          attention.length === 1
            ? "no único processo em atenção"
            : max === attention.length
              ? `em todos os ${attention.length} processos em atenção`
              : `em ${max} de ${attention.length} processos em atenção`;
        insights.push({
          key: "cause",
          tone: "info",
          text: (
            <>
              {pluralize(ids.length, "Causa mais comum", "Causas mais comuns")}:{" "}
              <strong>{listNames(labels, 3)}</strong>,{" "}
              {pluralize(ids.length, "marcada", "marcadas")} {where}
              {focus.length > 0 ? (
                <>
                  : o foco deve ser <strong>{listNames(focus, 3)}</strong>
                </>
              ) : null}
              .
            </>
          ),
        });
      }
    }
  }

  // 9. Qualidade do cadastro: processos sem gestor ou sem revisão recente.
  const noManager = processes.filter((p) => !p.manager.trim());
  if (noManager.length > 0) {
    insights.push({
      key: "no-manager",
      tone: "info",
      text: (
        <>
          <strong>{noManager.length}</strong>{" "}
          {pluralize(noManager.length, "processo", "processos")} sem gestor
          definido: <strong>{listNames(noManager.map((p) => p.name))}</strong>.
        </>
      ),
      href: "/user/panorama",
      cta: "Completar no Panorama",
    });
  }
  const stale = attention.filter(
    (p) => p.updatedAt && daysBetween(p.updatedAt, today) >= STALE_DAYS,
  );
  if (stale.length > 0) {
    insights.push({
      key: "stale",
      tone: "info",
      text: (
        <>
          <strong>{listNames(stale.map((p) => p.name))}</strong>{" "}
          {pluralize(stale.length, "está", "estão")} em atenção sem revisão há
          mais de {STALE_DAYS} dias.
        </>
      ),
    });
  }

  // 10. Quando nada preocupa, diz isso claramente.
  if (!insights.some((i) => i.tone === "bad" || i.tone === "warn")) {
    const functioning = processes.filter((p) => p.status === funcionando.id).length;
    insights.push({
      key: "good",
      tone: "good",
      text:
        attention.length === 0 ? (
          <>
            Nenhum processo em {critico.label.toLowerCase()} ou{" "}
            {alerta.label.toLowerCase()}
            {openActions.length > 0 ? " e todas as ações dentro do prazo" : ""}.{" "}
            {functioning > 0 ? (
              <>
                <strong>{formatPercent(percent(functioning, processes.length))}</strong>{" "}
                dos processos funcionando.
              </>
            ) : null}
          </>
        ) : (
          <>Todas as ações estão dentro do prazo e os processos em atenção têm plano.</>
        ),
    });
  }

  return insights
    .sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone])
    .slice(0, MAX_INSIGHTS);
}
