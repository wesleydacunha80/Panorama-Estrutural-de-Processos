"use client";

import {
  Fragment,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import {
  CalendarRange,
  Check,
  ChevronDown,
  CircleCheck,
  CircleHelp,
  FileSpreadsheet,
  Layers,
  Link2,
  Loader2,
  Lock,
  Search,
  SlidersHorizontal,
  UserMinus,
  UserPlus,
  WifiOff,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Status, StatusLabel } from "@/components/ui/status";
import {
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";
import { useMediaQuery } from "@/hooks/use-media-query";
import { FacetedFilter } from "@/components/panorama/faceted-filter";
import { PanoramaShell } from "@/components/panorama/panorama-shell";
import { SelectFilter } from "@/components/panorama/select-filter";
import { ShiftsDialog } from "@/components/panorama/shifts-dialog";
import { exportHeadcountXlsx } from "@/lib/panorama/export-xlsx";
import { pluralize } from "@/lib/panorama/format";
import { IconByName } from "@/lib/panorama/icons";
import {
  HEADCOUNT_SITUATIONS,
  headcountRows,
  headcountTotals,
  MAX_PEOPLE,
  MAX_PEOPLE_INPUT_LENGTH,
  normalizeName,
  parsePeople,
  type HeadcountChange,
  type HeadcountRow,
  type HeadcountSituation,
  type WorkShift,
} from "@/lib/panorama/headcount";
import { usePanorama } from "@/lib/panorama/store";
import { useHeadcount } from "@/lib/panorama/use-headcount";
import { cn } from "@/lib/utils";

/** Quantos processos listar em cada painel de decisão (celular / a partir de md). */
const ALERT_LIMIT_MOBILE = 4;
const ALERT_LIMIT = 8;

/** Alvos de toque de 44px abaixo de lg (onde a tela vira cartões). */
const TOUCH = "max-lg:min-h-11";
const FOCUS = "focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none";
const TEXT_BUTTON = cn(
  "rounded-sm font-semibold text-primary underline-offset-4 hover:underline",
  FOCUS,
);
/** Foco visível em linhas e cartões que recebem foco pelo código (tabIndex -1). */
const ROW_FOCUS =
  "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
/** Destaque da linha encontrada: some em 200ms (DESIGN.md › motion). */
const ROW_TRANSITION = "motion-safe:transition-colors motion-safe:duration-200 motion-safe:ease-out";

/**
 * Uma cor por significado, em toda a página (resumo, selos, painéis, totais):
 * vermelho = faltam pessoas; âmbar = sobram; verde = adequado.
 * Mesmas famílias do `Status` (error / warning / success).
 */
const TONE = {
  contratar: {
    text: "text-destructive",
    panel: "border-destructive/30 bg-destructive/5",
    chip: "hover:border-destructive/40 hover:bg-destructive/5",
  },
  excedente: {
    text: "text-amber-800 dark:text-amber-300",
    panel: "border-amber-500/40 bg-amber-500/5",
    chip: "hover:border-amber-500/50 hover:bg-amber-500/5",
  },
} as const;

/**
 * Vocabulário único: situação = "Faltam pessoas" / "Sobram pessoas" / "Adequado" /
 * "Sem objetivo"; quantidade = "Faltam N" / "Sobram N". Vale para filtros, selos,
 * painéis, totais e a planilha exportada.
 */
const SITUATION_META: Record<
  HeadcountSituation,
  {
    label: string;
    color: string;
    variant: "error" | "warning" | "success" | "default";
    icon: LucideIcon;
  }
> = {
  contratar: {
    label: "Faltam pessoas",
    color: "var(--destructive)",
    variant: "error",
    icon: UserPlus,
  },
  excedente: {
    label: "Sobram pessoas",
    color: "var(--color-amber-500)",
    variant: "warning",
    icon: UserMinus,
  },
  adequado: { label: "Adequado", color: "var(--success)", variant: "success", icon: CircleCheck },
  "sem-objetivo": {
    label: "Sem objetivo",
    color: "var(--muted-foreground)",
    variant: "default",
    icon: CircleHelp,
  },
};

const SITUATION_OPTIONS = HEADCOUNT_SITUATIONS.map((value) => ({
  value,
  label: SITUATION_META[value].label,
  color: SITUATION_META[value].color,
  icon: SITUATION_META[value].icon,
}));

const missingLabel = (count: number) => `${pluralize(count, "Falta", "Faltam")} ${count}`;
const surplusLabel = (count: number) => `${pluralize(count, "Sobra", "Sobram")} ${count}`;
const people = (count: number) => `${count} ${pluralize(count, "pessoa", "pessoas")}`;
const processesLabel = (count: number) => `${count} ${pluralize(count, "processo", "processos")}`;

/** Texto do selo de uma linha: "Faltam 3", "Sobram 1", "Adequado", "Sem objetivo". */
function situationText(row: HeadcountRow) {
  if (row.situation === "contratar") return missingLabel(-(row.difference ?? 0));
  if (row.situation === "excedente") return surplusLabel(row.difference ?? 0);
  return SITUATION_META[row.situation].label;
}

type Filters = {
  search: string;
  areas: string[];
  processes: string[];
  shifts: string[];
  situation: HeadcountSituation | "";
};

const NO_FILTERS: Filters = { search: "", areas: [], processes: [], shifts: [], situation: "" };

/**
 * O que a tela mostra para um conjunto de filtros, calculado uma vez (ao carregar
 * e quando os filtros mudam), nunca a partir dos números em edição:
 * - `ids`: processos que passaram nos filtros. Editar um número que muda a
 *   situação não tira a linha da tela (o campo não some no meio do salvamento).
 * - `open`: áreas abertas no celular, que o usuário pode abrir e fechar.
 */
type View = { key: string; ids: Set<string> | null; open: Record<string, boolean> };

function SituationBadge({ row }: { row: HeadcountRow }) {
  const { variant, icon: Icon } = SITUATION_META[row.situation];
  return (
    <Status variant={variant}>
      <Icon aria-hidden="true" className="size-3.5" />
      <StatusLabel className="tabular-nums">{situationText(row)}</StatusLabel>
    </Status>
  );
}

/** Linha que saiu do filtro de situação depois de editada: fica até os filtros mudarem. */
function ChangedNote({ row }: { row: HeadcountRow }) {
  return (
    <span className="block text-xs text-muted-foreground">
      {row.situation === "adequado" ? "Agora adequado" : "Mudou de situação"}
    </span>
  );
}

/** Processo que o usuário só pode ver: cadeado com o motivo, também para leitores de tela. */
function ViewOnlyMark() {
  return (
    <span title="Somente visualização" className="inline-flex shrink-0 align-[-2px]">
      <Lock aria-hidden="true" className="size-3.5 text-muted-foreground" />
      <span className="sr-only"> (somente visualização)</span>
    </span>
  );
}

/** Número de destaque do resumo: "Faltam 12" / "Sobram 3". */
function Headline({
  label,
  value,
  processCount,
  toneClass,
}: {
  label: string;
  value: number;
  processCount: number;
  toneClass: string;
}) {
  return (
    <div>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl leading-none font-bold tabular-nums md:text-3xl",
          value > 0 ? toneClass : "text-foreground",
        )}
      >
        {value}
      </p>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {value > 0
          ? `${pluralize(value, "pessoa", "pessoas")} em ${processesLabel(processCount)}`
          : "Nenhum processo"}
      </p>
    </div>
  );
}

/** Totais gerais: sempre de todos os processos, com ou sem filtro. */
function Summary({
  totals,
  shiftCount,
  processCount,
  targetProcesses,
  currentWithTarget,
  withoutTargetActive,
  filtered,
  onToggleWithoutTarget,
}: {
  totals: ReturnType<typeof headcountTotals>;
  shiftCount: number;
  processCount: number;
  /** Processos com objetivo: o objetivo só soma esses. */
  targetProcesses: number;
  /** Pessoas hoje nos processos com objetivo (a comparação justa com o objetivo). */
  currentWithTarget: number;
  withoutTargetActive: boolean;
  filtered: boolean;
  onToggleWithoutTarget: () => void;
}) {
  const withoutTarget = totals.bySituation["sem-objetivo"];
  return (
    <section
      aria-label="Resumo do quadro"
      className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-xl bg-card px-4 py-3.5 ring-1 ring-foreground/10 sm:px-5"
    >
      <div className="flex gap-8">
        <Headline
          label={pluralize(totals.missing, "Falta", "Faltam")}
          value={totals.missing}
          processCount={totals.bySituation.contratar}
          toneClass={TONE.contratar.text}
        />
        <Headline
          label={pluralize(totals.surplus, "Sobra", "Sobram")}
          value={totals.surplus}
          processCount={totals.bySituation.excedente}
          toneClass={TONE.excedente.text}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground sm:border-l sm:pl-6">
        <p>
          <span className="font-semibold text-foreground tabular-nums">
            Atual {totals.current}
          </span>{" "}
          · {shiftCount} {pluralize(shiftCount, "escala", "escalas")} ·{" "}
          {processesLabel(processCount)}
        </p>
        <p>
          <span className="font-semibold text-foreground tabular-nums">
            Objetivo {totals.target}
          </span>{" "}
          ({processesLabel(targetProcesses)} com objetivo
          {targetProcesses > 0 ? (
            <span className="tabular-nums">; atual neles: {currentWithTarget}</span>
          ) : null}
          )
        </p>
        {withoutTarget === 0 ? (
          <p>Todos os processos com objetivo</p>
        ) : (
          <p>
            <button
              type="button"
              aria-pressed={withoutTargetActive}
              onClick={onToggleWithoutTarget}
              className={cn(
                TEXT_BUTTON,
                "inline-flex items-center gap-1 text-xs",
                TOUCH,
              )}
            >
              {withoutTargetActive ? <Check aria-hidden="true" className="size-3.5" /> : null}
              Ver {processesLabel(withoutTarget)} sem objetivo
            </button>
          </p>
        )}
      </div>
      <p className="min-w-56 flex-1 text-xs text-pretty text-muted-foreground sm:text-right">
        {filtered ? "Totais de todos os processos, sem os filtros. " : null}
        Faltas e sobras são contadas por processo: uma não compensa a outra.
      </p>
    </section>
  );
}

/** Processos que pedem decisão, do maior desvio para o menor. */
function DecisionPanel({
  tone,
  rows,
  active,
  nameOf,
  onSelect,
  onToggle,
  onShowAll,
}: {
  tone: "contratar" | "excedente";
  rows: HeadcountRow[];
  active: boolean;
  nameOf: (processId: string) => string;
  onSelect: (processId: string) => void;
  onToggle: () => void;
  /** Aplica o filtro desta situação (sem alternar) e rola até a tabela. */
  onShowAll: () => void;
}) {
  if (rows.length === 0) return null;
  const hire = tone === "contratar";
  const { icon: Icon } = SITUATION_META[tone];
  const colors = TONE[tone];
  const amount = (row: HeadcountRow) => Math.abs(row.difference ?? 0);
  const amountLabel = (count: number) => (hire ? missingLabel(count) : surplusLabel(count));
  const sorted = [...rows].sort((a, b) => amount(b) - amount(a));
  const total = rows.reduce((sum, row) => sum + amount(row), 0);
  const titleId = `${tone}-title`;

  return (
    <section
      aria-labelledby={titleId}
      className={cn("min-w-0 flex-1 basis-80 rounded-xl border p-3 sm:p-4", colors.panel)}
    >
      <div className="flex items-start gap-2.5">
        <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", colors.text)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id={titleId} className={cn("text-sm font-bold", colors.text)}>
              {amountLabel(total)} {pluralize(total, "pessoa", "pessoas")} em{" "}
              {processesLabel(rows.length)}
            </h2>
            <button
              type="button"
              aria-pressed={active}
              onClick={onToggle}
              className={cn(
                TEXT_BUTTON,
                "inline-flex items-center gap-1 text-xs",
                TOUCH,
              )}
            >
              {active ? <Check aria-hidden="true" className="size-3.5" /> : null}
              Ver só estes na tabela
            </button>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">Do maior desvio para o menor.</p>
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {sorted.slice(0, ALERT_LIMIT).map((row, index) => (
              <li
                key={row.processId}
                className={cn("max-w-full", index >= ALERT_LIMIT_MOBILE && "max-md:hidden")}
              >
                <button
                  type="button"
                  aria-label={`${nameOf(row.processId)}: ${amountLabel(amount(row))}. Ver na tabela`}
                  onClick={() => onSelect(row.processId)}
                  className={cn(
                    "flex min-h-9 max-w-full items-center gap-2 rounded-md border border-border bg-card px-2.5 text-xs font-semibold motion-safe:transition-colors motion-safe:duration-150",
                    TOUCH,
                    FOCUS,
                    colors.chip,
                  )}
                >
                  <span className="truncate">{nameOf(row.processId)}</span>
                  <span className={cn("shrink-0 tabular-nums", colors.text)}>
                    {amountLabel(amount(row))}
                  </span>
                </button>
              </li>
            ))}
            {!active && sorted.length > ALERT_LIMIT_MOBILE ? (
              <li
                className={cn(
                  "flex items-center",
                  sorted.length <= ALERT_LIMIT && "md:hidden",
                )}
              >
                <button
                  type="button"
                  onClick={onShowAll}
                  className={cn(TEXT_BUTTON, "px-1 text-xs", TOUCH)}
                >
                  Ver todos ({sorted.length})
                </button>
              </li>
            ) : null}
          </ul>
        </div>
      </div>
    </section>
  );
}

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * Número editável: salva ao sair do campo e mostra salvando / salvo / não salvo.
 * Na tabela, Enter e ↑/↓ andam pela coluna; nos cartões do celular, pela ordem do cartão.
 * Um valor inválido fica no campo, marcado, até ser corrigido ou desfeito (Esc).
 * O erro aparece no fluxo, logo abaixo do campo: não cobre a linha de baixo nem é cortado.
 */
function PeopleInput({
  value,
  label,
  column,
  className,
  align = "center",
  onSave,
  onAnnounce,
}: {
  value: number | null;
  label: string;
  /** Identifica a coluna, para navegar entre as linhas. */
  column: string;
  className?: string;
  /** Alinhamento da mensagem de erro: centro na tabela, direita nos cartões. */
  align?: "center" | "end";
  onSave: (value: number | null) => Promise<boolean>;
  /** Aviso para a região de leitores de tela da página (só falhas). */
  onAnnounce: (message: string) => void;
}) {
  // `null` = não está editando: mostra o valor salvo.
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [state, setState] = useState<SaveState>("idle");
  const messageId = useId();
  const invalidText = `Use um número inteiro de 0 a ${MAX_PEOPLE.toLocaleString("pt-BR")}`;

  // "Tentar novamente" no aviso deu certo: o valor salvo já é o digitado.
  if (state === "error" && draft !== null && parsePeople(draft) === value) {
    setDraft(null);
    setState("idle");
  }

  useEffect(() => {
    if (state !== "saved") return;
    const timer = setTimeout(() => setState("idle"), 1600);
    return () => clearTimeout(timer);
  }, [state]);

  function markInvalid() {
    setInvalid(true);
    onAnnounce(`${label}: valor inválido. ${invalidText}.`);
  }

  async function commit() {
    if (draft === null) return;
    const next = parsePeople(draft);
    if (next === undefined) {
      markInvalid();
      return;
    }
    setInvalid(false);
    if (next === value) {
      setDraft(null);
      if (state === "error") setState("idle");
      return;
    }
    const typed = draft;
    setDraft(null);
    setState("saving");
    const ok = await onSave(next);
    if (ok) {
      setState("saved");
    } else {
      // Mantém o que foi digitado: sair do campo de novo tenta salvar outra vez.
      setState("error");
      setDraft(typed);
      onAnnounce(`${label}: não salvo.`);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setDraft(null);
      setInvalid(false);
      if (state === "error") setState("idle");
      return;
    }
    const step =
      event.key === "Enter" || event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    if (draft !== null && parsePeople(draft) === undefined) {
      markInvalid();
      return;
    }
    const container = event.currentTarget.closest("table, [data-headcount-cards]");
    const inCards = container?.hasAttribute("data-headcount-cards") ?? false;
    const inputs = [
      ...(container?.querySelectorAll<HTMLInputElement>("input[data-column]") ?? []),
    ].filter(
      (input) =>
        (inCards || input.dataset.column === column) &&
        // Ignora campos de áreas recolhidas.
        input.offsetParent !== null,
    );
    const next = inputs[inputs.indexOf(event.currentTarget) + step];
    if (next) next.focus();
    else event.currentTarget.blur();
  }

  const message = invalid
    ? invalidText
    : state === "error"
      ? "Não salvo · Enter para tentar de novo"
      : null;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 flex-col gap-1",
        align === "end" ? "items-end" : "items-center",
      )}
    >
      <span className="relative inline-flex">
        <Input
          value={draft ?? value?.toString() ?? ""}
          inputMode="numeric"
          maxLength={MAX_PEOPLE_INPUT_LENGTH}
          enterKeyHint="next"
          autoComplete="off"
          aria-label={label}
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? messageId : undefined}
          data-column={column}
          placeholder="–"
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            if (invalid && parsePeople(event.target.value) !== undefined) setInvalid(false);
          }}
          onBlur={commit}
          onKeyDown={handleKeyDown}
          className={cn("w-16 px-1 text-center tabular-nums", className)}
        />
        {state === "saving" ? (
          <Loader2
            aria-hidden="true"
            className="absolute -top-1.5 -right-1.5 size-4 animate-spin rounded-full bg-card p-px text-muted-foreground"
          />
        ) : state === "saved" ? (
          <CircleCheck
            aria-hidden="true"
            className="absolute -top-1.5 -right-1.5 size-4 rounded-full bg-card text-success"
          />
        ) : null}
      </span>
      {message ? (
        <span
          id={messageId}
          className={cn(
            "w-max max-w-36 text-xs leading-tight font-medium text-pretty text-destructive",
            align === "end" ? "text-right" : "text-center",
          )}
        >
          {message}
        </span>
      ) : null}
    </span>
  );
}

/** Mesmo limite do `lg:` do Tailwind (64rem; media query usa os 16px do navegador). */
const DESKTOP_QUERY = "(width >= 64rem)";

/** Cabeçalho da tabela preso abaixo da barra do app (h-14), contra a rolagem da página. */
const HEAD = "sticky top-14 z-20 bg-navy";

function LoadingSkeleton() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">Carregando…</span>
      <div className="h-24 rounded-xl bg-card ring-1 ring-foreground/10 motion-safe:animate-pulse" />
      <div className="grid gap-3 md:grid-cols-2">
        <div className="h-32 rounded-xl bg-muted/70 motion-safe:animate-pulse" />
        <div className="h-32 rounded-xl bg-muted/70 motion-safe:animate-pulse" />
      </div>
      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        <div className="h-16 border-b bg-muted/40" />
        <div className="h-10 bg-navy/80" />
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex h-12 items-center gap-4 border-b px-4">
            <div className="h-3 w-40 rounded bg-muted motion-safe:animate-pulse" />
            <div className="h-6 w-28 rounded bg-muted motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PessoasPage() {
  const { toast } = useToast();
  const { areas, processes, hydrated, permissions, canEditProcess } = usePanorama();
  const {
    data,
    loaded,
    failed,
    stale,
    updatedAt,
    fetching,
    retry,
    saveChange,
    saveMany,
    saveShift,
    removeShift,
  } = useHeadcount();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // Filtros de antes de "ver um processo", para voltar a eles.
  const [previousFilters, setPreviousFilters] = useState<Filters | null>(null);
  // Abaixo de lg: os filtros começam recolhidos.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [shiftsOpen, setShiftsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [view, setView] = useState<View | null>(null);
  // "área|escala" sendo vinculada a toda a área.
  const [linking, setLinking] = useState<string | null>(null);
  // Única região de avisos para leitores de tela (só falhas, com o contexto).
  const [announcement, setAnnouncement] = useState({ text: "", count: 0 });
  // Linha (ou a tabela) para onde rolar depois de filtrar.
  const [focusTarget, setFocusTarget] = useState<{ id: string; at: number } | null>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  // Dados mais recentes, para os "Desfazer" dos avisos decidirem na hora do clique.
  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const { shifts } = data;
  const ready = hydrated && loaded;
  const canManageShifts = permissions.headcount.manageShifts;
  // Ignora escalas excluídas enquanto estavam selecionadas.
  const shiftFilter = filters.shifts.filter((id) => shifts.some((shift) => shift.id === id));
  const processById = useMemo(
    () => new Map(processes.map((process) => [process.id, process])),
    [processes],
  );
  const nameOf = (id: string) => processById.get(id)?.name ?? "—";
  const areaOf = (processId: string) => processById.get(processId)?.areaId;

  const rows = useMemo(
    () =>
      headcountRows(
        processes.map((process) => process.id),
        data,
      ),
    [processes, data],
  );
  const { totals, toHire, toReduce, currentWithTarget } = useMemo(
    () => ({
      totals: headcountTotals(rows),
      toHire: rows.filter((row) => row.situation === "contratar"),
      toReduce: rows.filter((row) => row.situation === "excedente"),
      currentWithTarget: rows
        .filter((row) => row.target !== null)
        .reduce((sum, row) => sum + row.current, 0),
    }),
    [rows],
  );
  const withoutTarget = totals.bySituation["sem-objetivo"];
  const withTarget = rows.length - withoutTarget;

  // Cartões (abaixo de lg) ou tabela: só um dos dois fica montado. Na hidratação
  // vale o desktop; a grade só aparece depois de `ready`, já com a largura real.
  const isDesktop = useMediaQuery(DESKTOP_QUERY, true);

  // A busca filtra com valor adiado: o campo responde na hora e a lista acompanha.
  const deferredSearch = useDeferredValue(filters.search);
  // Sem acentos e sem diferença de maiúsculas ("Expedicao" acha "Expedição").
  const term = normalizeName(deferredSearch);
  const hasFilters = Boolean(
    term ||
      filters.areas.length ||
      filters.processes.length ||
      shiftFilter.length ||
      filters.situation,
  );
  const matches = (row: HeadcountRow) => {
    const process = processById.get(row.processId);
    return (
      process !== undefined &&
      (!term || normalizeName(process.name).includes(term)) &&
      (filters.areas.length === 0 || filters.areas.includes(process.areaId)) &&
      (filters.processes.length === 0 || filters.processes.includes(process.id)) &&
      // Basta o processo ter uma das escalas, mesmo com 0 pessoas.
      (shiftFilter.length === 0 || shiftFilter.some((id) => id in row.byShift)) &&
      (!filters.situation || row.situation === filters.situation)
    );
  };

  // Recalcula o que mostrar só quando os filtros mudam (ou ao carregar).
  const filterKey = JSON.stringify([
    term,
    filters.areas,
    filters.processes,
    shiftFilter,
    filters.situation,
  ]);
  if (ready && view?.key !== filterKey) {
    const live = rows.filter(matches);
    const liveAreas = new Set(live.map((row) => areaOf(row.processId)));
    const open: Record<string, boolean> = {};
    for (const area of areas) {
      open[area.id] =
        hasFilters ||
        liveAreas.size === 1 ||
        live.some((row) => areaOf(row.processId) === area.id && row.situation !== "adequado");
    }
    setView({
      key: filterKey,
      ids: hasFilters ? new Set(live.map((row) => row.processId)) : null,
      open,
    });
  }
  const currentView = view?.key === filterKey ? view : null;
  const frozenIds = currentView?.ids;
  const filtered = currentView
    ? frozenIds
      ? rows.filter((row) => frozenIds.has(row.processId))
      : rows
    : rows.filter(matches);

  const groups = areas
    .map((area) => ({
      area,
      rows: filtered.filter((row) => areaOf(row.processId) === area.id),
    }))
    .filter((group) => group.rows.length > 0);
  const filteredTotals = headcountTotals(filtered);

  /** Linha que ficou na tela, mas já não está na situação filtrada. */
  const leftSituation = (row: HeadcountRow) =>
    Boolean(filters.situation) && row.situation !== filters.situation;

  /** Filtros do painel recolhível (a busca fica sempre à vista). */
  const panelFilterCount = [filters.areas.length, shiftFilter.length, filters.situation].filter(
    Boolean,
  ).length;

  const activeFilterNames = [
    term ? `busca "${filters.search.trim()}"` : null,
    filters.areas.length
      ? `${filters.areas.length} ${pluralize(filters.areas.length, "área", "áreas")}`
      : null,
    filters.processes.length ? `processo ${filters.processes.map(nameOf).join(", ")}` : null,
    shiftFilter.length
      ? `${shiftFilter.length} ${pluralize(shiftFilter.length, "escala", "escalas")}`
      : null,
    filters.situation ? `situação "${SITUATION_META[filters.situation].label}"` : null,
  ].filter(Boolean);

  useEffect(() => {
    if (!focusTarget) return;
    const frame = requestAnimationFrame(() => {
      const row = [
        ...document.querySelectorAll<HTMLElement>(
          `[data-process-row="${CSS.escape(focusTarget.id)}"]`,
        ),
      ].find((element) => element.offsetParent !== null);
      // Sem linha: foca a região da tabela, que anuncia o nome e a contagem.
      const element = row ?? tableRef.current;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      element?.scrollIntoView({
        block: row ? "center" : "start",
        behavior: reduce ? "auto" : "smooth",
      });
      element?.focus({ preventScroll: true });
    });
    const timer = setTimeout(() => setFocusTarget(null), 2200);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [focusTarget]);

  function announce(text: string) {
    setAnnouncement((current) => ({ text, count: current.count + 1 }));
  }

  function update(patch: Partial<Filters>) {
    setFilters((current) => ({ ...current, ...patch }));
    setPreviousFilters(null);
  }

  function clearFilters() {
    setFilters(NO_FILTERS);
    setPreviousFilters(null);
  }

  function toggleArea(areaId: string, open: boolean) {
    setView((current) => current && { ...current, open: { ...current.open, [areaId]: open } });
  }

  /** Mostra um processo na tabela; o "×" do filtro devolve os filtros de antes. */
  function showOnly(processId: string) {
    setPreviousFilters(filters);
    setFilters({ ...NO_FILTERS, processes: [processId] });
    setFocusTarget({ id: processId, at: Date.now() });
  }

  function leaveProcess() {
    setFilters(previousFilters ?? { ...filters, processes: [] });
    setPreviousFilters(null);
  }

  /** Aplica (não alterna) a situação e leva o foco à tabela. */
  function showSituation(situation: HeadcountSituation) {
    update({ situation, processes: [] });
    setFocusTarget({ id: "table", at: Date.now() });
  }

  function toggleSituation(situation: HeadcountSituation) {
    if (filters.situation === situation) update({ situation: "", processes: [] });
    else showSituation(situation);
  }

  /** Pessoas lançadas agora (`null` = escala não vinculada), lidas na hora do clique. */
  function peopleNow(processId: string, shiftId: string) {
    return (
      dataRef.current.counts.find((row) => row.processId === processId && row.shiftId === shiftId)
        ?.people ?? null
    );
  }

  function savePeople(row: HeadcountRow, name: string, shift: WorkShift, next: number | null) {
    return saveChange(
      { processId: row.processId, shiftId: shift.id, people: next ?? 0 },
      `Pessoas em ${name} · ${shift.name}`,
    );
  }

  async function saveTarget(row: HeadcountRow, name: string, target: number | null) {
    const previous = row.target;
    const what = `Objetivo de ${name}`;
    const ok = await saveChange({ processId: row.processId, target }, what);
    if (ok && target === null && previous !== null) {
      toast({
        title: `${what} removido`,
        description: "O processo passa a ficar sem objetivo.",
        timeout: 8000,
        action: {
          label: "Desfazer",
          onClick: () => void saveChange({ processId: row.processId, target: previous }, what),
        },
      });
    }
    return ok;
  }

  /** Vincula ou desvincula uma escala de um processo, com "Desfazer". */
  async function toggleLink(row: HeadcountRow, name: string, shiftId: string, link: boolean) {
    const shiftName = shifts.find((shift) => shift.id === shiftId)?.name ?? "escala";
    const previous = row.byShift[shiftId] ?? 0;
    const what = `Vínculo de ${name} · ${shiftName}`;
    const ok = await saveChange(
      { processId: row.processId, shiftId, people: link ? 0 : null },
      what,
    );
    if (!ok) return;
    toast({
      title: link ? `${shiftName} vinculada a ${name}` : `${shiftName} desvinculada de ${name}`,
      description: link
        ? "Com 0 pessoas."
        : previous > 0
          ? `${people(previous)} ${pluralize(previous, "removida", "removidas")}.`
          : undefined,
      type: "success",
      timeout: 8000,
      action: {
        label: "Desfazer",
        onClick: () => {
          const now = peopleNow(row.processId, shiftId);
          // Só desfaz se ninguém mexeu no vínculo depois.
          if (link ? now !== 0 : now !== null) {
            toast({
              title: "Não foi possível desfazer",
              description: link
                ? `Já há pessoas lançadas em ${shiftName}.`
                : `${shiftName} já foi vinculada de novo.`,
            });
            return;
          }
          void saveChange(
            { processId: row.processId, shiftId, people: link ? null : previous },
            what,
          );
        },
      },
    });
  }

  /**
   * Várias alterações de uma vez: um aviso de resumo (com "Desfazer", se houver)
   * e um único aviso de erro com "Tentar novamente" só para as que falharam.
   */
  async function saveBatch(
    inputs: HeadcountChange[],
    copy: { done: (count: number) => string; failed: (count: number) => string; detail?: string },
    undo?: (done: HeadcountChange[]) => void,
  ) {
    const { succeeded, failed } = await saveMany(inputs);
    if (succeeded.length) {
      toast({
        title: copy.done(succeeded.length),
        description: copy.detail,
        type: "success",
        timeout: 8000,
        action: undo ? { label: "Desfazer", onClick: () => undo(succeeded) } : undefined,
      });
    }
    if (failed.length) {
      const title = copy.failed(failed.length);
      toast({
        title,
        description: "Verifique a conexão e tente de novo.",
        type: "error",
        timeout: 10_000,
        action: {
          label: "Tentar novamente",
          onClick: () => void saveBatch(failed, copy, undo),
        },
      });
      announce(`${title}.`);
    }
  }

  /** Desfaz um vínculo em massa: só nos processos que continuam com 0 pessoas. */
  function undoAreaLink(done: HeadcountChange[], shift: WorkShift) {
    const still = done.filter((input) => peopleNow(input.processId, shift.id) === 0);
    const kept = done.length - still.length;
    if (still.length === 0) {
      toast({
        title: "Não foi possível desfazer",
        description: `Os processos já têm pessoas lançadas em ${shift.name}.`,
      });
      return;
    }
    void saveBatch(
      still.map((input) => ({ processId: input.processId, shiftId: shift.id, people: null })),
      {
        done: (count) => `${shift.name} desvinculada de ${processesLabel(count)}`,
        failed: (count) => `Não foi possível desvincular ${shift.name} de ${processesLabel(count)}`,
        detail: kept
          ? `${processesLabel(kept)} ${pluralize(kept, "continua vinculado porque já tem pessoas", "continuam vinculados porque já têm pessoas")}.`
          : undefined,
      },
    );
  }

  /** Processos editáveis de uma área, com ou sem filtros. */
  const editableRowsOf = (areaId: string) =>
    rows.filter((row) => areaOf(row.processId) === areaId && isEditable(row.processId));

  /** Vincula a escala a todos os processos editáveis da área que ainda não a têm. */
  async function linkToArea(areaId: string, shift: WorkShift) {
    const inputs: HeadcountChange[] = editableRowsOf(areaId)
      .filter((row) => !(shift.id in row.byShift))
      .map((row) => ({ processId: row.processId, shiftId: shift.id, people: 0 }));
    if (inputs.length === 0) return;
    setLinking(`${areaId}|${shift.id}`);
    try {
      await saveBatch(
        inputs,
        {
          done: (count) => `${shift.name} vinculada a ${processesLabel(count)}`,
          failed: (count) => `Não foi possível vincular ${shift.name} a ${processesLabel(count)}`,
          detail: "Com 0 pessoas em cada um.",
        },
        (done) => undoAreaLink(done, shift),
      );
    } finally {
      setLinking(null);
    }
  }

  /** Exporta o que está na tabela, com os filtros aplicados. */
  async function handleExport() {
    setExporting(true);
    try {
      await exportHeadcountXlsx(
        groups,
        shifts,
        nameOf,
        (row) => SITUATION_META[row.situation].label,
      );
      toast({
        title: "Planilha exportada",
        description: `${processesLabel(filtered.length)}${hasFilters ? ", com os filtros aplicados" : ""}.`,
        type: "success",
      });
    } catch {
      toast({
        title: "Não foi possível exportar",
        description: "Tente novamente em instantes.",
        type: "error",
      });
    } finally {
      setExporting(false);
    }
  }

  const exportLabel = exporting
    ? "Exportando…"
    : hasFilters
      ? "Exportar filtrados"
      : "Exportar Excel";

  const isEditable = (processId: string) => canEditProcess(processId);
  const canEditPeople = permissions.headcount.update;
  const canEditTarget = permissions.headcount.updateTarget;
  const canEditAny = canEditPeople || canEditTarget;

  const shiftsWithDescription = shifts.filter((shift) => shift.description.trim());

  const savedNote = "Os números são salvos ao sair do campo.";
  const subtitle = canManageShifts
    ? `Vincule as escalas de cada processo, informe as pessoas e compare com o objetivo. ${savedNote}`
    : canEditPeople && canEditTarget
      ? `Informe as pessoas de cada escala e o objetivo de cada processo. ${savedNote}`
      : canEditPeople
        ? `Informe as pessoas de cada escala e compare com o objetivo. ${savedNote}`
        : canEditTarget
          ? `Defina o objetivo de cada processo e compare com as pessoas de cada escala. ${savedNote}`
          : "Pessoas de cada processo por escala, comparadas com o objetivo.";

  const updatedTime = updatedAt
    ? new Date(updatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : null;

  const exportIcon = exporting ? (
    <Loader2 className="size-4 animate-spin" />
  ) : (
    <FileSpreadsheet className="size-4" />
  );

  return (
    <PanoramaShell
      title="Pessoas"
      subtitle={subtitle}
      titleActions={
        canManageShifts ? (
          <Button
            onClick={() => setShiftsOpen(true)}
            disabled={!loaded}
            className={cn("gap-1.5 bg-navy text-navy-foreground hover:bg-navy/90", TOUCH)}
          >
            <CalendarRange className="size-4" />
            Cadastro de escalas{loaded ? ` (${shifts.length})` : ""}
          </Button>
        ) : null
      }
    >
      <p aria-live="polite" className="sr-only">
        {announcement.text}
        {/* Alterna um espaço para repetir o mesmo aviso. */}
        {announcement.count % 2 ? " " : ""}
      </p>

      {failed ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-10 text-center text-sm"
        >
          Não foi possível carregar o quadro de pessoas.
          <Button
            variant="outline"
            onClick={retry}
            disabled={fetching}
            className={cn("gap-1.5", TOUCH)}
          >
            {fetching ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
            {fetching ? "Tentando…" : "Tentar novamente"}
          </Button>
        </div>
      ) : !ready ? (
        <LoadingSkeleton />
      ) : processes.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card px-4 py-14 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Layers className="size-6" />
          </span>
          <p className="text-sm font-semibold">Nenhum processo disponível.</p>
          <p className="max-w-md text-sm text-pretty text-muted-foreground">
            Os processos cadastrados no Panorama aparecem aqui para receber o objetivo e as
            pessoas de cada escala. Se você esperava ver processos, eles podem estar em áreas
            que não estão liberadas para você.
          </p>
          <Link href="/user/panorama" className={cn(buttonVariants({ variant: "outline" }), TOUCH)}>
            Ir para o Panorama
          </Link>
        </div>
      ) : (
        <>
          {stale ? (
            <div
              role="status"
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-2.5 text-sm"
            >
              <WifiOff
                aria-hidden="true"
                className="size-4 shrink-0 text-amber-800 dark:text-amber-300"
              />
              <span className="min-w-0 flex-1">
                Sem conexão.{" "}
                {updatedTime ? `Mostrando dados de ${updatedTime}.` : "Mostrando os últimos dados."}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={retry}
                disabled={fetching}
                className={cn("gap-1.5", TOUCH)}
              >
                {fetching ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : null}
                {fetching ? "Tentando…" : "Tentar novamente"}
              </Button>
            </div>
          ) : null}

          <Summary
            totals={totals}
            shiftCount={shifts.length}
            processCount={rows.length}
            targetProcesses={withTarget}
            currentWithTarget={currentWithTarget}
            withoutTargetActive={filters.situation === "sem-objetivo"}
            filtered={hasFilters}
            onToggleWithoutTarget={() => toggleSituation("sem-objetivo")}
          />

          {toHire.length || toReduce.length ? (
            <div className="flex flex-wrap gap-3">
              <DecisionPanel
                tone="contratar"
                rows={toHire}
                active={filters.situation === "contratar"}
                nameOf={nameOf}
                onSelect={showOnly}
                onToggle={() => toggleSituation("contratar")}
                onShowAll={() => showSituation("contratar")}
              />
              <DecisionPanel
                tone="excedente"
                rows={toReduce}
                active={filters.situation === "excedente"}
                nameOf={nameOf}
                onSelect={showOnly}
                onToggle={() => toggleSituation("excedente")}
                onShowAll={() => showSituation("excedente")}
              />
            </div>
          ) : withTarget > 0 ? (
            <p className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/5 px-4 py-3 text-sm font-medium">
              <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success" />
              Todos os processos com objetivo estão com o quadro adequado.
            </p>
          ) : null}

          {/*
            `overflow-clip` (e não `hidden`/`auto`): arredonda os cantos sem criar um
            contêiner de rolagem, então o cabeçalho e os totais da tabela grudam na
            rolagem da página. Em troca, a tabela não tem rolagem horizontal: ela só
            aparece a partir de lg (abaixo disso viram cartões) e todas as colunas
            quebram linha, então cabe na largura sem precisar rolar para o lado.
          */}
          <div
            ref={tableRef}
            role="region"
            aria-label={`Quadro de pessoas: ${processesLabel(filtered.length)}`}
            tabIndex={-1}
            className={cn(
              "scroll-mt-20 overflow-clip rounded-xl bg-card shadow-xs ring-1 ring-foreground/10",
              "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            )}
          >
            <div
              role="search"
              aria-label="Filtros do quadro de pessoas"
              className="flex flex-wrap items-center gap-2 border-b p-3"
            >
              <div className="relative w-full min-w-56 sm:w-auto sm:max-w-sm sm:flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={filters.search}
                  onChange={(event) => update({ search: event.target.value })}
                  placeholder="Buscar processo…"
                  className={cn("pl-9", TOUCH)}
                  aria-label="Buscar processos"
                />
              </div>
              <div className="flex w-full gap-2 lg:hidden">
                <Button
                  variant="outline"
                  aria-expanded={filtersOpen}
                  aria-controls="headcount-filters"
                  onClick={() => setFiltersOpen((open) => !open)}
                  className="min-h-11 flex-1 gap-1.5"
                >
                  <SlidersHorizontal className="size-4" />
                  Filtros{panelFilterCount > 0 ? ` (${panelFilterCount})` : ""}
                </Button>
                <Button
                  variant="outline"
                  onClick={handleExport}
                  disabled={exporting || filtered.length === 0}
                  className="min-h-11 flex-1 gap-1.5"
                >
                  {exportIcon}
                  {exportLabel}
                </Button>
              </div>
              {/* `contents`: a partir de lg os filtros seguem na mesma linha. */}
              <div
                id="headcount-filters"
                className={cn("contents", !filtersOpen && "max-lg:hidden")}
              >
                <FacetedFilter
                  label="Áreas"
                  allLabel={`Todas as áreas (${areas.length})`}
                  searchPlaceholder="Buscar área…"
                  emptyText="Nenhuma área encontrada."
                  options={areas.map((area) => ({
                    value: area.id,
                    label: area.name,
                    color: area.color,
                    count: processes.filter((process) => process.areaId === area.id).length,
                  }))}
                  value={filters.areas}
                  onValueChange={(next) => update({ areas: next })}
                  className="w-full sm:w-52 sm:shrink-0"
                />
                <FacetedFilter
                  label="Escalas"
                  allLabel={`Todas as escalas (${shifts.length})`}
                  searchPlaceholder="Buscar escala…"
                  emptyText="Nenhuma escala encontrada."
                  options={shifts.map((shift) => ({
                    value: shift.id,
                    label: shift.name,
                    count: rows.filter((row) => shift.id in row.byShift).length,
                  }))}
                  value={shiftFilter}
                  onValueChange={(next) => update({ shifts: next })}
                  className="w-full sm:w-52 sm:shrink-0"
                />
                <SelectFilter
                  label="Situação"
                  allLabel="Todas as situações"
                  options={SITUATION_OPTIONS}
                  value={filters.situation}
                  onValueChange={(next) =>
                    update({ situation: next as HeadcountSituation | "", processes: [] })
                  }
                  className="w-full sm:w-52 sm:shrink-0"
                />
              </div>
              {filters.processes.length ? (
                <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-primary/30 bg-primary/5 py-0.5 pr-0.5 pl-2.5 text-xs font-semibold">
                  <span className="truncate">
                    Mostrando: {filters.processes.map(nameOf).join(", ")}
                  </span>
                  <button
                    type="button"
                    onClick={leaveProcess}
                    aria-label={
                      previousFilters ? "Voltar aos filtros anteriores" : "Remover filtro de processo"
                    }
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-primary/10 hover:text-foreground max-lg:size-10",
                      FOCUS,
                    )}
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : null}
              {hasFilters ? (
                <Button variant="ghost" onClick={clearFilters} className={cn("gap-1.5", TOUCH)}>
                  <X className="size-4" />
                  Limpar filtros
                </Button>
              ) : null}
              <p
                aria-live="polite"
                aria-atomic="true"
                className="ml-auto text-xs font-medium text-muted-foreground tabular-nums"
              >
                {processesLabel(filtered.length)}
                {hasFilters ? ` de ${rows.length}` : ""}
              </p>
              <Button
                variant="outline"
                onClick={handleExport}
                disabled={exporting || filtered.length === 0}
                className="gap-1.5 max-lg:hidden"
              >
                {exportIcon}
                {exportLabel}
              </Button>
            </div>

            {shifts.length === 0 ? (
              <p className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                <CalendarRange className="size-4 shrink-0" />
                {canManageShifts ? (
                  <>
                    Nenhuma escala cadastrada. Cadastre as escalas e vincule aos processos.
                    <button
                      type="button"
                      onClick={() => setShiftsOpen(true)}
                      className={cn(TEXT_BUTTON, TOUCH)}
                    >
                      Cadastrar primeira escala
                    </button>
                  </>
                ) : (
                  "Nenhuma escala cadastrada ainda. Peça a um gerente para cadastrar e vincular as escalas."
                )}
              </p>
            ) : shiftsWithDescription.length ? (
              <p className="border-b px-4 py-2 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Escalas: </span>
                {shiftsWithDescription.map((shift, index) => (
                  <Fragment key={shift.id}>
                    {index > 0 ? " · " : null}
                    <span className="font-semibold text-foreground">{shift.name}</span>{" "}
                    {shift.description}
                  </Fragment>
                ))}
              </p>
            ) : null}

            {filtered.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-4 py-12 text-center text-sm text-muted-foreground">
                <p>
                  Nenhum processo encontrado com estes filtros
                  {activeFilterNames.length ? ` (${activeFilterNames.join(", ")})` : ""}.
                </p>
                <Button variant="outline" onClick={clearFilters} className={TOUCH}>
                  Limpar filtros
                </Button>
              </div>
            ) : (
              <>
                {/* Só o layout da largura atual fica montado (cartões abaixo de lg, tabela a partir dele). */}
                {!isDesktop ? (
                <div data-headcount-cards="" className="lg:hidden">
                  {groups.map(({ area, rows: areaRows }) => {
                    const areaTotals = headcountTotals(areaRows);
                    const open = currentView?.open[area.id] ?? true;
                    const areaEditable = editableRowsOf(area.id);
                    return (
                      <details
                        key={area.id}
                        open={open}
                        onToggle={(event) => {
                          const next = event.currentTarget.open;
                          if (next !== open) toggleArea(area.id, next);
                        }}
                        className="group/area border-b"
                      >
                        <summary
                          className={cn(
                            "flex min-h-12 cursor-pointer list-none items-center gap-3 bg-muted px-4 py-2.5 [&::-webkit-details-marker]:hidden",
                            "max-[359px]:flex-wrap",
                            FOCUS,
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: area.color }}
                          />
                          {/* Sem <h3>: dentro de <summary> o título perde a semântica. */}
                          <span className="min-w-0 flex-1 text-sm font-bold break-words">
                            {area.name}
                          </span>
                          <span className="shrink-0 text-right text-xs font-semibold">
                            <span className="block tabular-nums">
                              Atual {areaTotals.current} · Objetivo {areaTotals.target}
                            </span>
                            <TotalsSummary totals={areaTotals} />
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className="size-4 shrink-0 text-muted-foreground group-open/area:rotate-180 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
                          />
                        </summary>
                        {canManageShifts && areaEditable.length && shifts.length ? (
                          <div className="border-t px-4 py-2">
                            <AreaShiftLinks
                              areaName={area.name}
                              shifts={shifts}
                              rows={areaEditable}
                              filtered={hasFilters}
                              pendingShiftId={
                                linking?.startsWith(`${area.id}|`)
                                  ? linking.slice(area.id.length + 1)
                                  : null
                              }
                              onLink={(shift) => void linkToArea(area.id, shift)}
                            />
                          </div>
                        ) : null}
                        <ul className="divide-y border-t">
                          {areaRows.map((row) => {
                            const name = nameOf(row.processId);
                            const editable = isEditable(row.processId);
                            const linked = shifts.filter((shift) => shift.id in row.byShift);
                            return (
                              <li
                                key={row.processId}
                                data-process-row={row.processId}
                                tabIndex={-1}
                                className={cn(
                                  "flex flex-col gap-2.5 px-4 py-3",
                                  ROW_TRANSITION,
                                  ROW_FOCUS,
                                  focusTarget?.id === row.processId && "bg-primary/5",
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="flex min-w-0 items-center gap-1.5 text-sm leading-snug font-semibold break-words">
                                    <IconByName
                                      name={processById.get(row.processId)?.icon}
                                      aria-hidden="true"
                                      className="mt-0.5 size-4 shrink-0 self-start text-muted-foreground"
                                    />
                                    <span className="min-w-0">{name}</span>
                                    {!editable && canEditAny ? <ViewOnlyMark /> : null}
                                  </h3>
                                  <div className="shrink-0 text-right">
                                    <SituationBadge row={row} />
                                    {leftSituation(row) ? <ChangedNote row={row} /> : null}
                                  </div>
                                </div>

                                {linked.length > 0 ? (
                                  <ul className="flex flex-col gap-1.5">
                                    {linked.map((shift) => (
                                      <li
                                        key={shift.id}
                                        className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 py-1 pr-1 pl-3 text-sm"
                                      >
                                        <span className="min-w-0 break-words">
                                          {shift.name}
                                          {shift.description ? (
                                            <span className="block text-xs text-muted-foreground">
                                              {shift.description}
                                            </span>
                                          ) : null}
                                        </span>
                                        {editable && canEditPeople ? (
                                          <PeopleInput
                                            value={row.byShift[shift.id]}
                                            label={`Pessoas em ${name}, escala ${shift.name}`}
                                            column={shift.id}
                                            align="end"
                                            className="h-11 w-20 bg-card"
                                            onSave={(next) => savePeople(row, name, shift, next)}
                                            onAnnounce={announce}
                                          />
                                        ) : (
                                          <strong className="px-3 py-1.5 tabular-nums">
                                            {row.byShift[shift.id]}
                                          </strong>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                ) : editable && canManageShifts ? null : (
                                  <p className="text-xs text-muted-foreground">
                                    Nenhuma escala vinculada. Peça a um gerente para vincular.
                                  </p>
                                )}

                                {editable && canManageShifts ? (
                                  <div>
                                    <ShiftLinks
                                      processName={name}
                                      shifts={shifts}
                                      byShift={row.byShift}
                                      onToggle={(shiftId, isLinked) =>
                                        void toggleLink(row, name, shiftId, isLinked)
                                      }
                                      onManage={() => setShiftsOpen(true)}
                                    />
                                  </div>
                                ) : null}

                                <div className="grid grid-cols-2 gap-2 text-sm font-semibold max-[359px]:grid-cols-1">
                                  <span className="flex min-h-12 items-center justify-between gap-2 rounded-lg bg-muted/60 px-3">
                                    Atual
                                    <strong className="text-lg tabular-nums">{row.current}</strong>
                                  </span>
                                  <span className="flex min-h-12 items-center justify-between gap-2 rounded-lg bg-muted/60 py-1 pr-1 pl-3">
                                    Objetivo
                                    {editable && canEditTarget ? (
                                      <PeopleInput
                                        value={row.target}
                                        label={`Objetivo de pessoas em ${name}`}
                                        column="target"
                                        align="end"
                                        className="h-11 w-20 bg-card text-lg font-bold"
                                        onSave={(target) => saveTarget(row, name, target)}
                                        onAnnounce={announce}
                                      />
                                    ) : (
                                      <strong className="pr-2 text-lg tabular-nums">
                                        {row.target ?? "–"}
                                      </strong>
                                    )}
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    );
                  })}
                  <footer className="flex items-center justify-between gap-3 bg-muted px-4 py-3 text-sm font-bold">
                    <span>{hasFilters ? "Total filtrado" : "Total geral"}</span>
                    <div className="text-right text-xs">
                      <p className="tabular-nums">
                        Atual {filteredTotals.current} · Objetivo {filteredTotals.target}
                      </p>
                      <TotalsSummary totals={filteredTotals} />
                    </div>
                  </footer>
                </div>
                ) : null}

                {isDesktop ? (
                <div className="max-lg:hidden">
                  {canEditAny ? (
                    <p className="border-b px-4 py-2 text-xs text-muted-foreground">
                      <kbd className="font-sans font-semibold text-foreground">Enter</kbd> ou{" "}
                      <kbd className="font-sans font-semibold text-foreground">↓</kbd> vai para a
                      próxima linha · <kbd className="font-sans font-semibold text-foreground">↑</kbd>{" "}
                      volta · <kbd className="font-sans font-semibold text-foreground">Esc</kbd>{" "}
                      desfaz
                    </p>
                  ) : null}
                  {/*
                    Sem rolagem própria: o cabeçalho gruda abaixo da barra do app e os
                    totais grudam no rodapé da janela (acima da barra de abas, se houver).
                  */}
                  <table className="w-full caption-bottom text-sm">
                    <TableHeader>
                      <TableRow className="surface-navy bg-navy text-navy-foreground hover:bg-navy">
                        <TableHead className={cn(HEAD, "w-[22%] px-4")}>Processo</TableHead>
                        <TableHead className={HEAD}>Pessoas por escala</TableHead>
                        <TableHead className={cn(HEAD, "text-center")}>Atual</TableHead>
                        <TableHead className={cn(HEAD, "text-center")}>Objetivo</TableHead>
                        <TableHead className={cn(HEAD, "pr-4")}>Situação</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {groups.map(({ area, rows: areaRows }) => {
                        const areaTotals = headcountTotals(areaRows);
                        const areaEditable = editableRowsOf(area.id);
                        return (
                          <Fragment key={area.id}>
                            <TableRow className="bg-muted font-semibold hover:bg-muted">
                              <TableHead
                                scope="rowgroup"
                                className="bg-muted px-4 font-bold whitespace-normal"
                              >
                                <span className="flex items-center gap-2">
                                  <span
                                    aria-hidden="true"
                                    className="size-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: area.color }}
                                  />
                                  <span className="min-w-0 break-words">{area.name}</span>
                                </span>
                              </TableHead>
                              <TableCell className="text-xs whitespace-normal">
                                <span className="flex flex-wrap items-center justify-between gap-2">
                                  <ShiftTotals shifts={shifts} byShift={areaTotals.byShift} />
                                  {canManageShifts && areaEditable.length && shifts.length ? (
                                    <AreaShiftLinks
                                      areaName={area.name}
                                      shifts={shifts}
                                      rows={areaEditable}
                                      filtered={hasFilters}
                                      pendingShiftId={
                                        linking?.startsWith(`${area.id}|`)
                                          ? linking.slice(area.id.length + 1)
                                          : null
                                      }
                                      onLink={(shift) => void linkToArea(area.id, shift)}
                                    />
                                  ) : null}
                                </span>
                              </TableCell>
                              <TableCell className="text-center tabular-nums">
                                {areaTotals.current}
                              </TableCell>
                              <TableCell className="text-center tabular-nums">
                                {areaTotals.target}
                              </TableCell>
                              <TableCell className="pr-4 text-xs">
                                <TotalsSummary totals={areaTotals} />
                              </TableCell>
                            </TableRow>
                            {areaRows.map((row) => {
                              const name = nameOf(row.processId);
                              const editable = isEditable(row.processId);
                              const highlighted = focusTarget?.id === row.processId;
                              return (
                                <TableRow
                                  key={row.processId}
                                  data-process-row={row.processId}
                                  tabIndex={-1}
                                  className={cn(
                                    ROW_TRANSITION,
                                    ROW_FOCUS,
                                    highlighted && "bg-primary/5 hover:bg-primary/5",
                                  )}
                                >
                                  <TableHead scope="row" className="px-4 whitespace-normal">
                                    <span className="flex items-center gap-1.5">
                                      <IconByName
                                        name={processById.get(row.processId)?.icon}
                                        aria-hidden="true"
                                        className="mt-0.5 size-4 shrink-0 self-start text-muted-foreground"
                                      />
                                      <span className="min-w-0 break-words">{name}</span>
                                      {!editable && canEditAny ? <ViewOnlyMark /> : null}
                                    </span>
                                  </TableHead>
                                  <TableCell className="whitespace-normal">
                                    <ul className="flex flex-wrap items-center gap-2">
                                      {shifts
                                        .filter((shift) => shift.id in row.byShift)
                                        .map((shift) => (
                                          <li
                                            key={shift.id}
                                            className="flex items-center gap-2 rounded-lg bg-muted/60 py-1 pr-1 pl-2.5 text-xs font-medium"
                                          >
                                            <span className="max-w-40 break-words">{shift.name}</span>
                                            {editable && canEditPeople ? (
                                              <PeopleInput
                                                value={row.byShift[shift.id]}
                                                label={`Pessoas em ${name}, escala ${shift.name}`}
                                                column={shift.id}
                                                className="w-14 bg-card"
                                                onSave={(next) => savePeople(row, name, shift, next)}
                                                onAnnounce={announce}
                                              />
                                            ) : (
                                              <strong className="px-1.5 text-sm tabular-nums">
                                                {row.byShift[shift.id]}
                                              </strong>
                                            )}
                                          </li>
                                        ))}
                                      <li>
                                        {editable && canManageShifts ? (
                                          <ShiftLinks
                                            processName={name}
                                            shifts={shifts}
                                            byShift={row.byShift}
                                            onToggle={(shiftId, linked) =>
                                              void toggleLink(row, name, shiftId, linked)
                                            }
                                            onManage={() => setShiftsOpen(true)}
                                          />
                                        ) : Object.keys(row.byShift).length === 0 ? (
                                          <span className="text-xs text-muted-foreground">
                                            Nenhuma escala vinculada. Peça a um gerente para vincular.
                                          </span>
                                        ) : null}
                                      </li>
                                    </ul>
                                  </TableCell>
                                  <TableCell className="text-center font-bold tabular-nums">
                                    {row.current}
                                  </TableCell>
                                  <TableCell className="text-center tabular-nums">
                                    {editable && canEditTarget ? (
                                      <PeopleInput
                                        value={row.target}
                                        label={`Objetivo de pessoas em ${name}`}
                                        column="target"
                                        onSave={(target) => saveTarget(row, name, target)}
                                        onAnnounce={announce}
                                      />
                                    ) : (
                                      (row.target ?? "–")
                                    )}
                                  </TableCell>
                                  <TableCell className="pr-4">
                                    <SituationBadge row={row} />
                                    {leftSituation(row) ? <ChangedNote row={row} /> : null}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </Fragment>
                        );
                      })}
                    </TableBody>
                    <TableFooter className="bg-muted">
                      <TableRow className="font-bold *:sticky *:bottom-[var(--bottom-nav-height,0px)] *:z-20 *:bg-muted">
                        <TableHead scope="row" className="bg-muted px-4 font-bold">
                          {hasFilters ? "Total filtrado" : "Total geral"}
                        </TableHead>
                        <TableCell className="text-xs whitespace-normal">
                          <ShiftTotals shifts={shifts} byShift={filteredTotals.byShift} />
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {filteredTotals.current}
                        </TableCell>
                        <TableCell className="text-center tabular-nums">
                          {filteredTotals.target}
                        </TableCell>
                        <TableCell className="pr-4 text-xs">
                          <TotalsSummary totals={filteredTotals} />
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </table>
                </div>
                ) : null}
              </>
            )}
          </div>
        </>
      )}

      <ShiftsDialog
        open={shiftsOpen}
        onOpenChange={setShiftsOpen}
        shifts={shifts}
        peopleByShift={totals.byShift}
        onSave={saveShift}
        onRemove={removeShift}
      />
    </PanoramaShell>
  );
}

const LINK_TRIGGER = cn(
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-dashed border-border px-2 text-xs font-semibold text-muted-foreground hover:border-primary/40 hover:text-primary max-lg:h-11 max-lg:px-3 motion-safe:transition-colors motion-safe:duration-150",
  FOCUS,
);

/** Escolhe quais escalas o processo usa; só elas aparecem na linha dele. */
function ShiftLinks({
  processName,
  shifts,
  byShift,
  onToggle,
  onManage,
}: {
  processName: string;
  shifts: WorkShift[];
  byShift: Record<string, number>;
  onToggle: (shiftId: string, linked: boolean) => void;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Escala com pessoas à espera de confirmação para desvincular.
  const [confirming, setConfirming] = useState<string | null>(null);
  // Caixas de cada escala, para devolver o foco ao fechar a confirmação.
  const boxes = useRef(new Map<string, HTMLElement>());
  const linkedCount = Object.keys(byShift).length;
  const triggerText = linkedCount === 0 ? "Vincular escalas" : "Vínculos";

  function closeConfirm(shiftId: string) {
    setConfirming(null);
    requestAnimationFrame(() => boxes.current.get(shiftId)?.focus());
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setConfirming(null);
      }}
    >
      <PopoverTrigger aria-label={`${triggerText}: ${processName}`} className={LINK_TRIGGER}>
        <Link2 className="size-3.5" />
        {triggerText}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-2 p-3">
        <p className="text-sm font-bold">Escalas de {processName}</p>
        {shifts.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nenhuma escala cadastrada ainda.</p>
        ) : (
          <ul className="flex max-h-72 flex-col overflow-y-auto">
            {shifts.map((shift) => {
              const count = byShift[shift.id] ?? 0;
              const linked = shift.id in byShift;
              return (
                <li key={shift.id}>
                  <label className="flex min-h-10 items-center gap-2 rounded-md px-1.5 py-1.5 text-sm hover:bg-muted/60">
                    <Checkbox
                      ref={(element: HTMLElement | null) => {
                        if (element) boxes.current.set(shift.id, element);
                        else boxes.current.delete(shift.id);
                      }}
                      checked={linked}
                      onCheckedChange={(checked) => {
                        if (checked !== true && count > 0) setConfirming(shift.id);
                        else onToggle(shift.id, checked === true);
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{shift.name}</span>
                      {shift.description ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {shift.description}
                        </span>
                      ) : null}
                    </span>
                    {count > 0 ? (
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        {people(count)}
                      </span>
                    ) : null}
                  </label>
                  {confirming === shift.id ? (
                    <div
                      role="alert"
                      className="mx-1.5 mb-1.5 flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs"
                    >
                      <p>
                        Desvincular {shift.name} remove{" "}
                        {count === 1 ? "1 pessoa lançada" : `as ${count} pessoas lançadas`} neste
                        processo.
                      </p>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            onToggle(shift.id, false);
                            closeConfirm(shift.id);
                          }}
                        >
                          Desvincular e remover
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => closeConfirm(shift.id)}>
                          Cancelar
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onManage();
          }}
          className={cn(TEXT_BUTTON, "self-start text-xs")}
        >
          Cadastro de escalas
        </button>
      </PopoverContent>
    </Popover>
  );
}

/** Vincula uma escala a todos os processos editáveis da área de uma vez. */
function AreaShiftLinks({
  areaName,
  shifts,
  rows,
  filtered,
  pendingShiftId,
  onLink,
}: {
  areaName: string;
  shifts: WorkShift[];
  /** Todos os processos editáveis da área, com ou sem filtros. */
  rows: HeadcountRow[];
  filtered: boolean;
  /** Escala sendo vinculada agora (desabilita os botões). */
  pendingShiftId: string | null;
  onLink: (shift: WorkShift) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`Vincular à área: ${areaName}`}
        className={cn(LINK_TRIGGER, "bg-card")}
      >
        <Link2 className="size-3.5" />
        Vincular à área
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-2 p-3">
        <p className="text-sm font-bold">Vincular a todos de {areaName}</p>
        <p className="text-xs text-muted-foreground">
          A escala entra com 0 pessoas nos processos que ainda não a têm
          {filtered ? ", inclusive os escondidos pelos filtros" : ""}.
        </p>
        <ul className="flex max-h-72 flex-col overflow-y-auto">
          {shifts.map((shift) => {
            const linked = rows.filter((row) => shift.id in row.byShift).length;
            const missing = rows.length - linked;
            const pending = pendingShiftId === shift.id;
            return (
              <li
                key={shift.id}
                className="flex min-h-10 items-center justify-between gap-2 px-1.5 py-1 text-sm"
              >
                <span className="min-w-0">
                  <span className="block truncate">{shift.name}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {linked} de {processesLabel(rows.length)}
                  </span>
                </span>
                {missing === 0 ? (
                  <span className="text-xs text-muted-foreground">Todos vinculados</span>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pendingShiftId !== null}
                    aria-label={`Vincular a ${processesLabel(missing)}: ${shift.name}, ${areaName}`}
                    onClick={() => onLink(shift)}
                    className="gap-1.5"
                  >
                    {pending ? (
                      <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                    ) : null}
                    Vincular a {processesLabel(missing)}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** "6x1 11 · 12x36 5": só as escalas vinculadas nas linhas somadas. */
function ShiftTotals({
  shifts,
  byShift,
}: {
  shifts: WorkShift[];
  byShift: Record<string, number>;
}) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
      {shifts
        .filter((shift) => shift.id in byShift)
        .map((shift) => (
          <span key={shift.id}>
            <span className="font-normal text-muted-foreground">{shift.name}</span>{" "}
            {byShift[shift.id]}
          </span>
        ))}
    </span>
  );
}

/** "Faltam 3 · Sobram 1" de uma área ou do total. */
function TotalsSummary({ totals }: { totals: { missing: number; surplus: number } }) {
  if (!totals.missing && !totals.surplus) {
    return <span className="font-normal text-muted-foreground">Sem desvios</span>;
  }
  return (
    <span className="flex justify-end gap-2 tabular-nums lg:justify-start">
      {totals.missing ? (
        <span className={TONE.contratar.text}>{missingLabel(totals.missing)}</span>
      ) : null}
      {totals.surplus ? (
        <span className={TONE.excedente.text}>{surplusLabel(totals.surplus)}</span>
      ) : null}
    </span>
  );
}
