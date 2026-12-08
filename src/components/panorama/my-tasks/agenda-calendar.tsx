"use client";

import { useMemo } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AgendaItem } from "@/lib/panorama/agenda";
import { agendaByDate, monthGrid, shiftMonth } from "@/lib/panorama/agenda";
import { pluralize } from "@/lib/panorama/format";
import { cn } from "@/lib/utils";
import { AgendaRow, KIND_META, type AgendaHandlers } from "./agenda-row";
import { MonthPicker } from "./month-picker";

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const MAX_CHIPS = 3;

const monthTitle = (month: string) => {
  const [year, index] = month.split("-").map(Number);
  const text = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
    new Date(year, index - 1, 1),
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const dayTitle = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  const text = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(
    new Date(year, month - 1, day),
  );
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Calendário do mês: cada dia com seus itens; o dia escolhido abre ao lado, com o campo de criar. */
export function AgendaCalendar({
  items,
  month,
  onMonthChange,
  selected,
  onSelect,
  onAdd,
  range,
  ...handlers
}: AgendaHandlers & {
  items: AgendaItem[];
  /** Período do filtro (AAAA-MM-DD; vazio = sem limite): os dias dentro dele ficam destacados. */
  range: { from: string; to: string };
  /** AAAA-MM. */
  month: string;
  onMonthChange: (month: string) => void;
  selected: string;
  onSelect: (day: string) => void;
  /** Abre o cadastro de tarefa com a data do dia. */
  onAdd: (day: string) => void;
}) {
  const { today } = handlers;
  const byDate = useMemo(() => agendaByDate(items), [items]);
  const days = useMemo(() => monthGrid(month), [month]);
  const selectedItems = byDate.get(selected) ?? [];
  const undated = items.filter((item) => !item.dueDate && !item.done).length;

  return (
    <div className="flex flex-col lg:flex-row">
      <div className="min-w-0 flex-1 border-b lg:border-r lg:border-b-0">
        <div className="flex items-center gap-2 px-4 py-3 sm:px-5">
          <h3 className="flex min-w-0 flex-1" aria-live="polite">
            <MonthPicker
              month={month}
              today={today}
              label={monthTitle(month)}
              onChange={onMonthChange}
              onToday={() => {
                onMonthChange(today.slice(0, 7));
                onSelect(today);
              }}
            />
          </h3>
          <Button
            variant="outline"
            size="sm"
            className="pointer-coarse:h-11"
            onClick={() => {
              onMonthChange(today.slice(0, 7));
              onSelect(today);
            }}
          >
            Hoje
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Mês anterior"
            className="pointer-coarse:size-11"
            onClick={() => onMonthChange(shiftMonth(month, -1))}
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Próximo mês"
            className="pointer-coarse:size-11"
            onClick={() => onMonthChange(shiftMonth(month, 1))}
          >
            <ChevronRight />
          </Button>
        </div>

        <div role="grid" aria-label={`Calendário de ${monthTitle(month)}`} className="px-2 pb-3 sm:px-3">
          <div role="row" className="grid grid-cols-7">
            {WEEKDAYS.map((weekday) => (
              <div key={weekday} role="columnheader" className="pb-1.5 text-center text-xs font-medium text-muted-foreground">
                {weekday}
              </div>
            ))}
          </div>
          {Array.from({ length: days.length / 7 }, (_, week) => (
            <div key={week} role="row" className="grid grid-cols-7 gap-px">
              {days.slice(week * 7, week * 7 + 7).map((day) => {
                const dayItems = byDate.get(day) ?? [];
                const open = dayItems.filter((item) => !item.done);
                const late = open.some((item) => item.overdue);
                const inMonth = day.startsWith(month);
                const hasRange = Boolean(range.from || range.to);
                const inRange =
                  hasRange && (!range.from || day >= range.from) && (!range.to || day <= range.to);
                const isToday = day === today;
                const isSelected = day === selected;
                const label = `${dayTitle(day)}${hasRange && !inRange ? " (fora do período)" : ""}: ${dayItems.length ? `${open.length} em aberto de ${dayItems.length}` : "nada marcado"}`;
                return (
                  <div key={day} role="gridcell" aria-selected={isSelected}>
                    <button
                      type="button"
                      onClick={() => onSelect(day)}
                      aria-label={label}
                      className={cn(
                        "flex h-full min-h-14 w-full flex-col gap-0.5 rounded-lg p-1 text-left outline-none transition-colors duration-150 ease-(--ease-out) sm:min-h-24 sm:p-1.5",
                        "hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50",
                        inRange && "bg-primary/5",
                        isSelected && "bg-primary/8 ring-1 ring-primary/40 hover:bg-primary/10",
                        (!inMonth || (hasRange && !inRange)) && "opacity-45",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-6 place-items-center self-end rounded-full text-xs font-medium tabular-nums sm:self-start",
                          isToday && "bg-primary text-primary-foreground",
                          !isToday && late && "text-destructive",
                        )}
                      >
                        {Number(day.slice(8))}
                      </span>
                      {/* Desktop: até 3 itens por dia; celular: só pontos. */}
                      <span className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                        {dayItems.slice(0, MAX_CHIPS).map((item) => {
                          const Icon = KIND_META[item.kind].icon;
                          return (
                            <span
                              key={item.key}
                              className={cn(
                                "flex min-w-0 items-center gap-1 rounded px-1 py-px text-[0.7rem] leading-4",
                                item.done
                                  ? "text-muted-foreground line-through"
                                  : item.overdue
                                    ? "bg-destructive/10 text-destructive"
                                    : "bg-muted text-foreground",
                              )}
                            >
                              <Icon aria-hidden="true" className="size-3 shrink-0" />
                              <span className="truncate">{item.title}</span>
                            </span>
                          );
                        })}
                        {dayItems.length > MAX_CHIPS ? (
                          <span className="px-1 text-[0.7rem] leading-4 font-medium text-muted-foreground">
                            +{dayItems.length - MAX_CHIPS} {pluralize(dayItems.length - MAX_CHIPS, "item", "itens")}
                          </span>
                        ) : null}
                      </span>
                      {open.length ? (
                        <span aria-hidden="true" className="flex justify-center gap-0.5 sm:hidden">
                          {open.slice(0, 3).map((item) => (
                            <span
                              key={item.key}
                              className={cn("size-1.5 rounded-full", item.overdue ? "bg-destructive" : "bg-primary")}
                            />
                          ))}
                        </span>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
          {undated > 0 ? (
            <p className="px-1 pt-2 text-xs text-muted-foreground">
              {undated} {pluralize(undated, "item sem prazo fica", "itens sem prazo ficam")} só na lista.
            </p>
          ) : null}
        </div>
      </div>

      <section aria-label={dayTitle(selected)} className="flex flex-col lg:w-96 lg:shrink-0">
        <div className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
          <h3 className="min-w-0 flex-1 text-base font-semibold tracking-tight text-balance">
            {selected === today ? "Hoje · " : ""}
            {dayTitle(selected)}
          </h3>
          <Button size="sm" variant="outline" className="pointer-coarse:h-11" onClick={() => onAdd(selected)}>
            <Plus data-icon="inline-start" />
            Tarefa neste dia
          </Button>
        </div>
        {selectedItems.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground sm:px-5">
            Nada marcado para este dia.
          </p>
        ) : (
          <ul className="divide-y">
            {selectedItems.map((item) => (
              <li key={item.key}>
                {/* Tarefas mantêm a data (para remarcar); ações e etapas já estão no dia. */}
                <AgendaRow item={item} hideDate={!item.task} exitOnComplete={false} {...handlers} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
