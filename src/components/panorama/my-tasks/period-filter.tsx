"use client";

import { useState } from "react";
import { CalendarRange, Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { presetRange, type PeriodPreset } from "@/lib/panorama/agenda";
import { formatShortDate } from "@/lib/panorama/format";
import { cn } from "@/lib/utils";

export type Period = { preset: PeriodPreset; from: string; to: string };
export const ANY_PERIOD: Period = { preset: "qualquer", from: "", to: "" };

const PRESETS: { value: Exclude<PeriodPreset, "personalizado">; label: string }[] = [
  { value: "qualquer", label: "Qualquer data" },
  { value: "hoje", label: "Hoje" },
  { value: "semana", label: "Próximos 7 dias" },
  { value: "mes", label: "Este mês" },
];

export function periodLabel(period: Period, today: string) {
  if (period.preset !== "personalizado") {
    return PRESETS.find((preset) => preset.value === period.preset)?.label ?? "Qualquer data";
  }
  const from = period.from ? formatShortDate(period.from, today) : "…";
  const to = period.to ? formatShortDate(period.to, today) : "…";
  return `${from} – ${to}`;
}

/** Filtro pelo prazo: períodos prontos ou um intervalo de/até. */
export function PeriodFilter({
  value,
  onChange,
  today,
}: {
  value: Period;
  onChange: (period: Period) => void;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const active = value.preset !== "qualquer";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className={cn("pointer-coarse:h-11", active && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary")}
          />
        }
      >
        <CalendarRange data-icon="inline-start" />
        <span className="sr-only">Período: </span>
        {periodLabel(value, today)}
        <ChevronDown data-icon="inline-end" className="opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="end" className="@container w-84 max-w-[calc(100vw-1rem)] gap-2 p-2">
        <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">Prazo dentro de</p>
        <div role="radiogroup" aria-label="Período" className="flex flex-col">
          {PRESETS.map((preset) => {
            const checked = value.preset === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => {
                  onChange({ preset: preset.value, ...presetRange(preset.value, today) });
                  setOpen(false);
                }}
                className="flex h-8 items-center justify-between rounded-md px-2 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-11"
              >
                {preset.label}
                {checked ? <Check aria-hidden="true" className="size-4 text-primary" /> : null}
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 border-t px-2 pt-2">
          <p className="text-xs font-medium text-muted-foreground">Ou escolha as datas</p>
          {/* Lado a lado só quando cada campo cabe "dd/mm/aaaa" + o botão do calendário. */}
          <div className="grid grid-cols-1 gap-2 @[19.5rem]:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              De
              <DatePicker
                value={value.from}
                onValueChange={(from) => onChange({ preset: "personalizado", from, to: value.to })}
                aria-label="Prazo a partir de"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Até
              <DatePicker
                value={value.to}
                min={value.from || undefined}
                onValueChange={(to) => onChange({ preset: "personalizado", from: value.from, to })}
                aria-label="Prazo até"
              />
            </label>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
