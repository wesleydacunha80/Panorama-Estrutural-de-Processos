"use client";

import { useId } from "react";
import { Hourglass, PartyPopper, SearchX, Sunrise } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { AgendaBucket, AgendaGroups, AgendaItem, AgendaStatus } from "@/lib/panorama/agenda";
import { AGENDA_BUCKETS } from "@/lib/panorama/agenda";
import { pluralize } from "@/lib/panorama/format";
import { cn } from "@/lib/utils";
import { AgendaRow, type AgendaHandlers } from "./agenda-row";

const BUCKET_META: Record<AgendaBucket, { title: string; tone?: "late" | "today" }> = {
  atrasadas: { title: "Atrasadas", tone: "late" },
  hoje: { title: "Hoje", tone: "today" },
  amanha: { title: "Amanhã" },
  semana: { title: "Próximos 7 dias" },
  depois: { title: "Mais adiante" },
  semPrazo: { title: "Sem prazo" },
};

const EMPTY: Record<AgendaStatus, { icon: LucideIcon; title: string; text: string }> = {
  abertas: {
    icon: Sunrise,
    title: "Nada em aberto",
    text: "Nenhuma ação, etapa ou tarefa pendente. Use “Nova tarefa” para anotar o que ficou combinado nas reuniões.",
  },
  atrasadas: { icon: Hourglass, title: "Nada atrasado", text: "Tudo o que está com você continua dentro do prazo." },
  concluidas: {
    icon: PartyPopper,
    title: "Nenhuma conclusão ainda",
    text: "O que você marcar como feito aparece aqui. Use o filtro de período para ver concluídas de outras datas.",
  },
};

/** Lista por data. "Em aberto" agrupa por prazo; atrasadas e concluídas são listas corridas. */
export function AgendaList({
  groups,
  status,
  filtered,
  ...handlers
}: AgendaHandlers & {
  groups: AgendaGroups;
  status: AgendaStatus;
  /** Busca ou período ativos: a mensagem de vazio fala dos filtros. */
  filtered: boolean;
}) {
  const sections: { key: string; title?: string; tone?: "late" | "today"; items: AgendaItem[] }[] =
    status === "abertas"
      ? AGENDA_BUCKETS.map((bucket) => ({ key: bucket, ...BUCKET_META[bucket], items: groups.open[bucket] }))
      : status === "atrasadas"
        ? [{ key: "atrasadas", items: groups.open.atrasadas }]
        : [{ key: "concluidas", items: groups.done }];
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);

  if (total === 0) {
    const { icon: Icon, title, text } = filtered
      ? { icon: SearchX, title: "Nada encontrado", text: "Nenhum item com a busca e o período escolhidos. Limpe os filtros para ver tudo." }
      : EMPTY[status];
    return (
      <div className="flex flex-col items-center gap-2 px-4 py-14 text-center">
        <Icon aria-hidden="true" className="size-6 text-muted-foreground" />
        <p className="text-base font-semibold">{title}</p>
        <p className="max-w-md text-sm text-pretty text-muted-foreground">{text}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {sections.map(({ key, ...section }) => (
        <AgendaSection key={key} {...section} {...handlers} />
      ))}
    </div>
  );
}

function AgendaSection({
  title,
  tone,
  items,
  ...handlers
}: AgendaHandlers & { title?: string; tone?: "late" | "today"; items: AgendaItem[] }) {
  const headingId = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={title ? headingId : undefined} className="border-t first:border-t-0">
      {title ? (
        <h3
          id={headingId}
          className={cn(
            "flex items-center gap-1.5 px-4 pt-4 pb-1 text-sm font-semibold sm:px-5",
            tone === "late" && "text-destructive",
            tone === "today" && "text-primary",
          )}
        >
          {title}
          <span
            className={cn(
              "rounded-full px-1.5 text-xs leading-5 font-semibold tabular-nums",
              tone === "late"
                ? "bg-destructive/10"
                : tone === "today"
                  ? "bg-primary/10"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {items.length}
          </span>
          <span className="sr-only">{pluralize(items.length, "item", "itens")}</span>
        </h3>
      ) : null}
      <ul className={cn(title ? "pb-2" : "py-1")}>
        {items.map((item) => (
          <li key={item.key}>
            <AgendaRow item={item} {...handlers} />
          </li>
        ))}
      </ul>
    </section>
  );
}
