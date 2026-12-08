"use client";

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const MONTHS = Array.from({ length: 12 }, (_, index) => {
  const date = new Date(2000, index, 1);
  const short = new Intl.DateTimeFormat("pt-BR", { month: "short" }).format(date).replace(".", "");
  const long = new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(date);
  return {
    short: short.charAt(0).toUpperCase() + short.slice(1),
    long: long.charAt(0).toUpperCase() + long.slice(1),
  };
});

/**
 * Título do mês do calendário como botão: abre um seletor de ano (setas) e
 * grade 3×4 de meses, para pular direto sem clicar mês a mês.
 */
export function MonthPicker({
  month,
  today,
  label,
  onChange,
  onToday,
}: {
  /** AAAA-MM mostrado. */
  month: string;
  /** AAAA-MM-DD. */
  today: string;
  /** Texto do título ("Dezembro de 2026"). */
  label: string;
  onChange: (month: string) => void;
  /** Volta para o mês atual (e seleciona hoje). */
  onToday: () => void;
}) {
  const [open, setOpen] = useState(false);
  const shownYear = Number(month.slice(0, 4));
  const [year, setYear] = useState(shownYear);
  const currentMonth = today.slice(0, 7);

  const handleOpenChange = (next: boolean) => {
    // Abre sempre no ano que está na tela.
    if (next) setYear(shownYear);
    setOpen(next);
  };

  const pick = (index: number) => {
    onChange(`${year}-${String(index + 1).padStart(2, "0")}`);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            aria-label={`${label}. Escolher mês e ano`}
            className="-ml-2 h-8 max-w-full gap-1 px-2 text-base font-semibold tracking-tight pointer-coarse:h-11"
          />
        }
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          data-icon="inline-end"
          aria-hidden="true"
          className="text-muted-foreground transition-transform duration-150 ease-(--ease-out) group-aria-expanded/button:rotate-180 motion-reduce:transition-none"
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-2 p-2">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Ano anterior"
            className="pointer-coarse:size-11"
            onClick={() => setYear((value) => value - 1)}
          >
            <ChevronLeft />
          </Button>
          <p aria-live="polite" className="flex-1 text-center text-sm font-semibold tabular-nums">
            {year}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Próximo ano"
            className="pointer-coarse:size-11"
            onClick={() => setYear((value) => value + 1)}
          >
            <ChevronRight />
          </Button>
        </div>

        <div role="group" aria-label={`Meses de ${year}`} className="grid grid-cols-3 gap-1">
          {MONTHS.map(({ short, long }, index) => {
            const value = `${year}-${String(index + 1).padStart(2, "0")}`;
            const selected = value === month;
            const isCurrent = value === currentMonth;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                aria-label={`${long} de ${year}${isCurrent ? " (mês atual)" : ""}`}
                onClick={() => pick(index)}
                className={cn(
                  "h-9 rounded-lg text-sm font-medium outline-none select-none pointer-coarse:h-11",
                  "transition-colors duration-150 ease-(--ease-out) focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected
                    ? "bg-primary text-primary-foreground"
                    : isCurrent
                      ? "text-primary ring-1 ring-primary/40 ring-inset hover:bg-primary/10"
                      : "text-foreground hover:bg-muted",
                )}
              >
                {short}
              </button>
            );
          })}
        </div>

        <div className="flex justify-end border-t pt-2">
          <Button
            variant="ghost"
            size="sm"
            className="pointer-coarse:h-11"
            onClick={() => {
              onToday();
              setOpen(false);
            }}
          >
            Ir para o mês atual
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
