"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useSearchParams } from "next/navigation";
import { cn } from "cn";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Eye,
  FileSpreadsheet,
  Keyboard,
  List,
  Lock,
  Pencil,
  SquareKanban,
  Table2,
  Plus,
  Search,
  SignalHigh,
  SignalLow,
  SignalMedium,
  SlidersHorizontal,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { DataGrid } from "@/components/data-grid/data-grid";
import { DataGridKeyboardShortcuts } from "@/components/data-grid/data-grid-keyboard-shortcuts";
import { DataGridRowHeightMenu } from "@/components/data-grid/data-grid-row-height-menu";
import { DataGridSortMenu } from "@/components/data-grid/data-grid-sort-menu";
import { DataGridViewMenu } from "@/components/data-grid/data-grid-view-menu";
import { getDataGridActionsColumn } from "@/components/data-grid/data-grid-actions-column";
import { getDataGridSelectColumn } from "@/components/data-grid/data-grid-select-column";
import { useDataGrid } from "@/hooks/use-data-grid";
import type { DataGridFeatures } from "@/lib/data-grid-features";
import { PanoramaShell } from "@/components/panorama/panorama-shell";
import { ActionCards } from "@/components/panorama/action-cards";
import { ActionKanban } from "@/components/panorama/action-kanban";
import { ActionDialog } from "@/components/panorama/action-dialog";
import { StepsAlert } from "@/components/panorama/steps-alert";
import { FacetedFilter } from "@/components/panorama/faceted-filter";
import {
  PlanLoadError,
  PlanSkeleton,
  usePanoramaLoadState,
} from "@/components/panorama/plano/plan-states";
import { StatusSummary } from "@/components/panorama/plano/status-summary";
import {
  DeleteActionsDialog,
  type DeleteRequest,
} from "@/components/panorama/plano/delete-actions-dialog";
import { UNDO_DELETE_MS, usePanorama } from "@/lib/panorama/store";
import { formatDate, todayISO } from "@/lib/panorama/format";
import { formatResponsibles, legacyResponsibles } from "@/lib/panorama/responsibles";
import {
  applySteps,
  DUE_SOON_DAYS,
  isStepLate,
  matchesStepFilter,
  nextStep,
  STEP_FILTERS,
  stepsError,
  type StepFilter,
} from "@/lib/panorama/steps";
import { exportActionsXlsx } from "@/lib/panorama/export-xlsx";
import {
  countByEffectiveStatus,
  effectiveActionStatus,
  isActionOverdue,
  isManualActionStatus,
  storedActionStatus,
} from "@/lib/panorama/action-status";
import type { DataChangeDetails } from "@/lib/data-grid-types";
import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  ACTION_STATUS_META,
  PRIORITY_META,
  type Action,
  type ActionInput,
  type ActionPriority,
  type ActionStatus,
  type Area,
  type Process,
} from "@/lib/panorama/types";
import { getIcon } from "@/lib/panorama/icons";

/**
 * Formulário aberto. Em "Nova ação", `defaults` guarda a área/o processo do filtro
 * no momento em que foi aberto (mudar o filtro depois não troca o formulário).
 */
type ActionDialogState = {
  action: Action | null;
  defaults?: { areaId?: string; processId?: string };
} | null;

/** Visão do plano: grade (padrão) ou quadro por status. Fica salva no navegador. */
type PlanView = "grade" | "quadro";
const VIEW_STORAGE_KEY = "plano-de-acao:visao";
const viewListeners = new Set<() => void>();

function readView(): PlanView {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === "quadro" ? "quadro" : "grade";
  } catch {
    return "grade";
  }
}

function writeView(view: PlanView) {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, view);
  } catch {
    // Sem armazenamento (modo privado): a troca vale só nesta visita.
  }
  memoryView = view;
  for (const listener of viewListeners) listener();
}

let memoryView: PlanView | null = null;

function subscribeView(listener: () => void) {
  viewListeners.add(listener);
  return () => {
    viewListeners.delete(listener);
  };
}

/** Celular (abaixo de md): só a lista de cartões; o Quadro não cabe na tela. */
const PHONE_QUERY = "(width < 48rem)";

function subscribePhone(listener: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function usePlanView() {
  const saved = useSyncExternalStore(
    subscribeView,
    () => memoryView ?? readView(),
    () => "grade" as PlanView,
  );
  const phone = useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
  // A escolha salva continua valendo quando a tela volta a ser larga.
  return phone ? "grade" : saved;
}

// "grade" é tabela a partir de lg e lista de cartões abaixo disso: o rótulo
// acompanha o que aparece na tela.
const VIEW_OPTIONS = [
  {
    value: "grade",
    label: "Tabela",
    icon: Table2,
    mobileLabel: "Lista",
    mobileIcon: List,
  },
  {
    value: "quadro",
    label: "Quadro",
    icon: SquareKanban,
    mobileLabel: "Quadro",
    mobileIcon: SquareKanban,
  },
] as const satisfies readonly {
  value: PlanView;
  label: string;
  icon: LucideIcon;
  mobileLabel: string;
  mobileIcon: LucideIcon;
}[];

/** Alternador Lista/Tabela | Quadro (controle segmentado). */
function ViewSwitch({
  value,
  onValueChange,
  className,
}: {
  value: PlanView;
  onValueChange: (view: PlanView) => void;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Modo de visualização"
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg bg-muted p-0.5 ring-1 ring-foreground/8",
        className,
      )}
    >
      {VIEW_OPTIONS.map(({ value: option, label, icon: Icon, mobileLabel, mobileIcon: MobileIcon }) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onValueChange(option)}
            className={cn(
              "inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium outline-none transition-[color,background-color,box-shadow] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-ring/60",
              active
                ? "bg-card text-foreground shadow-xs ring-1 ring-foreground/10"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {/* Abaixo de sm só o texto: com Filtros e Exportar, cabe em 320px. */}
            <MobileIcon aria-hidden="true" className="size-4 max-sm:hidden lg:hidden" />
            <Icon aria-hidden="true" className="size-4 max-lg:hidden" />
            <span className="lg:hidden">{mobileLabel}</span>
            <span className="max-lg:hidden">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

// Mesmos obrigatórios do formulário de ação (ActionDialog).
const REQUIRED_ACTION_FIELDS = [
  "areaId",
  "processId",
  "problem",
  "action",
  "responsibles",
] as const satisfies readonly (keyof ActionInput)[];

const REQUIRED_FIELD_LABELS: Record<
  (typeof REQUIRED_ACTION_FIELDS)[number],
  string
> = {
  areaId: "Área",
  processId: "Processo",
  problem: "Problema / oportunidade",
  action: "Ação proposta",
  responsibles: "Responsável",
};

// Ícone de "sinal" por nível (padrão Linear/Jira): a prioridade fica legível
// mesmo sem depender só da cor.
const PRIORITY_ICONS: Record<ActionPriority, LucideIcon> = {
  alta: SignalHigh,
  media: SignalMedium,
  baixa: SignalLow,
};

function toActionInput(action: Action): ActionInput {
  return {
    processId: action.processId,
    areaId: action.areaId,
    problem: action.problem,
    action: action.action,
    // Lista, ou o texto "Ana, Bruno" vindo da edição/colagem na grade.
    responsibles: legacyResponsibles(action.responsibles),
    priority: action.priority,
    // "Atrasada" vem do prazo e nunca é gravada (legado vira "em andamento").
    status: storedActionStatus(action.status),
    startDate: action.startDate,
    dueDate: action.dueDate,
    progress: Math.min(100, Math.max(0, Math.round(action.progress || 0))),
    notes: action.notes,
    steps: action.steps,
  };
}

function getSelectedActions(
  rowSelection: Record<string, boolean>,
  actionById: Map<string, Action>,
): Action[] {
  return Object.entries(rowSelection)
    .filter(([, selected]) => selected)
    .map(([id]) => actionById.get(id))
    .filter((action): action is Action => action !== undefined);
}

// Cores do tema (mesmos sinais dos alertas de etapa), não hex fixos.
const STEP_FILTER_META: Record<StepFilter, { label: string; color: string }> = {
  vencidas: { label: "Com etapa vencida", color: "var(--destructive)" },
  "a-vencer": {
    label: `Com etapa a vencer (${DUE_SOON_DAYS} dias)`,
    color: "var(--warning)",
  },
  "em-aberto": { label: "Com etapa em aberto", color: "var(--info)" },
  "sem-etapas": { label: "Sem etapas", color: "var(--muted-foreground)" },
};

/** ?status= da URL, se for um status de ação válido; senão sem filtro. */
function getStatusFromParam(value: string | null): ActionStatus[] {
  return ACTION_STATUSES.filter((status) => status === value);
}

/** Em aberto primeiro, pelo prazo mais próximo; concluídas no fim (como os cartões). */
function compareByUrgency(a: Action, b: Action) {
  const doneA = a.status === "concluida";
  const doneB = b.status === "concluida";
  if (doneA !== doneB) return doneA ? 1 : -1;
  // Sem prazo vai depois das que têm; empate pelo ID.
  return (
    (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
    a.id.localeCompare(b.id, undefined, { numeric: true })
  );
}

/** Altura da grade pela janela (menos cabeçalho, resumo e filtros acima dela). */
const GRID_OFFSET_PX = 340;
const GRID_MIN_HEIGHT_PX = 360;

function subscribeResize(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function useGridHeight() {
  return useSyncExternalStore(
    subscribeResize,
    () => Math.max(GRID_MIN_HEIGHT_PX, window.innerHeight - GRID_OFFSET_PX),
    () => 600,
  );
}

/**
 * Ordenar / Altura / Colunas ficam subordinados aos filtros: gatilhos sem
 * borda nem fundo (ghost), em texto secundário, dentro do grupo "Exibição".
 */
const SUBTLE_TRIGGERS = [
  "[&_[data-slot=button]]:border-transparent [&_[data-slot=button]]:bg-transparent [&_[data-slot=button]]:shadow-none [&_[data-slot=button]]:text-muted-foreground",
  "[&_[data-slot=button]:hover]:bg-muted [&_[data-slot=button]:hover]:text-foreground",
  "[&_[data-slot=select-trigger]]:border-transparent [&_[data-slot=select-trigger]]:bg-transparent [&_[data-slot=select-trigger]]:shadow-none",
  "[&_[data-slot=select-trigger]:hover]:bg-muted",
].join(" ");

/** Abre o diálogo de atalhos da grade (o mesmo Ctrl+/ que ele escuta na janela). */
function openShortcutsDialog() {
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "/", ctrlKey: true, bubbles: true }),
  );
}

/** ?etapas= da URL, se for uma situação válida; senão sem filtro. */
function getStepFilterFromParam(value: string | null): StepFilter[] {
  return STEP_FILTERS.filter((filter) => filter === value);
}

/** Valor de um filtro vindo da URL (?area= / ?process=); vazio = todos. */
function getAreaFilterFromParam(value: string | null): string[] {
  return value && value !== "todas" && value !== "todos" ? [value] : [];
}

/** Filtros da lista; cada um pode esconder uma ação. */
type PlanFilterKey =
  | "search"
  | "area"
  | "process"
  | "status"
  | "priority"
  | "responsible"
  | "steps";

type PlanFilters = {
  term: string;
  areas: string[];
  processes: string[];
  statuses: ActionStatus[];
  priorities: ActionPriority[];
  /** Chaves em minúsculas (ver `responsibleKey`). */
  responsibles: string[];
  steps: StepFilter[];
};

/** Mesmo nome com outra caixa ("ana" / "Ana") é a mesma pessoa. */
function responsibleKey(name: string) {
  return name.toLocaleLowerCase("pt-BR");
}

/**
 * Responsáveis da ação e das etapas (etapa sem responsável segue os da ação,
 * que já estão na lista). Nome exibido = primeira grafia encontrada.
 */
function actionResponsibles(action: Action): Map<string, string> {
  const names = new Map<string, string>();
  for (const name of [
    ...action.responsibles,
    ...action.steps.flatMap((step) => step.responsibles),
  ]) {
    const key = responsibleKey(name);
    if (!names.has(key)) names.set(key, name);
  }
  return names;
}

/** Busca: ID, textos, responsáveis (da ação e das etapas), área e processo. */
function matchesSearch(
  action: Action,
  term: string,
  areaById: Map<string, Area>,
  processById: Map<string, Process>,
) {
  if (!term) return true;
  return [
    action.id,
    action.problem,
    action.action,
    ...action.responsibles,
    ...action.steps.flatMap((step) => [step.title, ...step.responsibles]),
    areaById.get(action.areaId)?.name ?? "",
    processById.get(action.processId)?.name ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .includes(term);
}

/** Filtros que escondem a ação (lista vazia = ela aparece). */
function filtersHiding(
  action: Action,
  filters: PlanFilters,
  today: string,
  areaById: Map<string, Area>,
  processById: Map<string, Process>,
): PlanFilterKey[] {
  const hiding: PlanFilterKey[] = [];
  if (filters.areas.length > 0 && !filters.areas.includes(action.areaId)) {
    hiding.push("area");
  }
  if (filters.processes.length > 0 && !filters.processes.includes(action.processId)) {
    hiding.push("process");
  }
  if (
    filters.statuses.length > 0 &&
    !filters.statuses.includes(effectiveActionStatus(action, today))
  ) {
    hiding.push("status");
  }
  if (filters.priorities.length > 0 && !filters.priorities.includes(action.priority)) {
    hiding.push("priority");
  }
  if (filters.responsibles.length > 0) {
    const names = actionResponsibles(action);
    if (!filters.responsibles.some((key) => names.has(key))) {
      hiding.push("responsible");
    }
  }
  if (
    filters.steps.length > 0 &&
    !filters.steps.some((filter) => matchesStepFilter(action, filter, today))
  ) {
    hiding.push("steps");
  }
  if (!matchesSearch(action, filters.term, areaById, processById)) {
    hiding.push("search");
  }
  return hiding;
}

/** Realce de "Ver ação": tinta da cor primária que se desfaz. */
const REVEAL_HIGHLIGHT_MS = 1500;
/** Quanto esperar a ação chegar do servidor antes de desistir de mostrá-la. */
const REVEAL_WAIT_MS = 10_000;
/** Quadros para a lista/grade desenhar a ação antes de desistir. */
const REVEAL_MAX_FRAMES = 30;

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Realça os elementos por ~1.5s: a tinta primária segura um instante e some com
 * a curva `--ease-out`. É só cor (sem deslocamento), então vale também com
 * movimento reduzido.
 */
function flashHighlight(elements: HTMLElement[]) {
  const root = getComputedStyle(document.documentElement);
  const primary = root.getPropertyValue("--primary").trim() || "currentColor";
  const easing = root.getPropertyValue("--ease-out").trim() || "ease-out";
  for (const element of elements) {
    const base = getComputedStyle(element).backgroundColor;
    const tint = `color-mix(in oklab, ${primary} 14%, ${base})`;
    element.animate(
      [
        { backgroundColor: tint },
        { backgroundColor: tint, offset: 0.35, easing },
        { backgroundColor: base },
      ],
      { duration: REVEAL_HIGHLIGHT_MS },
    );
  }
}

/** Item visível (cartão da lista ou do quadro) que mostra a ação `id`. */
function findActionItem(container: HTMLElement, id: string) {
  return [...container.querySelectorAll<HTMLElement>("li, article")].find(
    (item) =>
      item.offsetParent !== null &&
      [...item.querySelectorAll<HTMLElement>("span, button")].some(
        (node) => node.childElementCount === 0 && node.textContent?.trim() === id,
      ),
  );
}

function countBy<T>(items: T[], getKey: (item: T) => string) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = getKey(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export default function PlanoDeAcaoPage() {
  const {
    areas,
    processes,
    actions,
    hydrated,
    scheduleRemoveActions,
    updateAction,
    updateActions,
    permissions,
    canEditProcess,
  } = usePanorama();
  const loadState = usePanoramaLoadState();
  const gridHeight = useGridHeight();
  const canCreateAction =
    permissions.action.create && processes.some((item) => canEditProcess(item.id));

  const searchParams = useSearchParams();
  const { toast } = useToast();
  const view = usePlanView();

  const [search, setSearch] = useState("");
  // Seleção múltipla: lista vazia = todas as áreas / todos os processos.
  const requestedArea = searchParams.get("area");
  const requestedProcess = searchParams.get("process");
  const requestedStatus = searchParams.get("status");
  const requestedSteps = searchParams.get("etapas");
  const [areaFilter, setAreaFilter] = useState<string[]>(() =>
    getAreaFilterFromParam(requestedArea),
  );
  const [processFilter, setProcessFilter] = useState<string[]>(() =>
    getAreaFilterFromParam(requestedProcess),
  );
  const [statusFilter, setStatusFilter] = useState<ActionStatus[]>(() =>
    getStatusFromParam(requestedStatus),
  );
  // Situação das etapas: a ação aparece se atender a qualquer uma das marcadas.
  const [stepFilter, setStepFilter] = useState<StepFilter[]>(() =>
    getStepFilterFromParam(requestedSteps),
  );
  // Reaplica os filtros quando ?area= / ?process= da URL mudam (ex.: vindo do
  // Panorama ou do Dashboard), ajustando o estado durante a renderização.
  const requestedKey = `${requestedArea ?? ""}|${requestedProcess ?? ""}|${requestedStatus ?? ""}|${requestedSteps ?? ""}`;
  const [syncedKey, setSyncedKey] = useState(requestedKey);
  if (requestedKey !== syncedKey) {
    setSyncedKey(requestedKey);
    setAreaFilter(getAreaFilterFromParam(requestedArea));
    setProcessFilter(getAreaFilterFromParam(requestedProcess));
    setStatusFilter(getStatusFromParam(requestedStatus));
    setStepFilter(getStepFilterFromParam(requestedSteps));
  }
  const [priorityFilter, setPriorityFilter] = useState<ActionPriority[]>([]);
  // Responsáveis (da ação ou de alguma etapa): basta um dos marcados.
  const [responsibleFilter, setResponsibleFilter] = useState<string[]>([]);
  // Só no celular: os filtros começam recolhidos.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dialog, setDialog] = useState<ActionDialogState>(null);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);
  // Incrementado quando uma edição é revertida: gera um novo array de dados
  // para a grade descartar a cópia local (com o campo vazio) e reexibir o salvo.
  const [gridRevision, setGridRevision] = useState(0);

  const areaById = useMemo(
    () => new Map(areas.map((area) => [area.id, area])),
    [areas],
  );
  const processById = useMemo(
    () => new Map(processes.map((process) => [process.id, process])),
    [processes],
  );
  const actionById = useMemo(
    () => new Map(actions.map((action) => [action.id, action])),
    [actions],
  );

  // "Ver ação" (toast de sucesso do formulário): `ready` = filtros já ajustados.
  const [reveal, setReveal] = useState<{ id: string; ready: boolean } | null>(null);
  // A ação pode ainda não ter chegado ao cache: espera a próxima renderização com ela.
  const revealTarget = reveal && !reveal.ready ? actionById.get(reveal.id) : undefined;
  if (reveal && revealTarget) {
    // Limpa só os filtros que a escondem (ajuste durante a renderização).
    const hiding = filtersHiding(
      revealTarget,
      {
        term: search.trim().toLowerCase(),
        areas: areaFilter,
        processes: processFilter,
        statuses: statusFilter,
        priorities: priorityFilter,
        responsibles: responsibleFilter,
        steps: stepFilter,
      },
      todayISO(),
      areaById,
      processById,
    );
    if (hiding.includes("search")) setSearch("");
    if (hiding.includes("area")) setAreaFilter([]);
    if (hiding.includes("process")) setProcessFilter([]);
    if (hiding.includes("status")) setStatusFilter([]);
    if (hiding.includes("priority")) setPriorityFilter([]);
    if (hiding.includes("responsible")) setResponsibleFilter([]);
    if (hiding.includes("steps")) setStepFilter([]);
    setReveal({ id: reveal.id, ready: true });
  }

  // Ação ainda fora do cache: desiste após um tempo (pode ter sido excluída).
  useEffect(() => {
    if (!reveal || reveal.ready) return;
    const timer = setTimeout(() => {
      setReveal(null);
      toast({
        title: `Ação ${reveal.id} não encontrada`,
        description:
          "Ela pode ter sido excluída ou movida para um processo fora do seu acesso.",
        type: "info",
      });
    }, REVEAL_WAIT_MS);
    return () => clearTimeout(timer);
  }, [reveal, toast]);

  // Ações atuais para callbacks chamados depois (ex.: o toast do formulário).
  const actionByIdRef = useRef(actionById);
  useEffect(() => {
    actionByIdRef.current = actionById;
  }, [actionById]);

  /** Reabre o formulário com o rascunho que não foi salvo. */
  const reopenDialog = useCallback((action: Action | null) => {
    setDialog({
      action: action ? (actionByIdRef.current.get(action.id) ?? action) : null,
    });
  }, []);

  const viewAction = useCallback((id: string) => {
    setReveal({ id, ready: false });
  }, []);

  // Contadores pelo status exibido: "Atrasada" = prazo vencido e não concluída.
  const statusCounts = countByEffectiveStatus(actions, todayISO());

  const statusOptions = ACTION_STATUSES.map((status) => ({
    value: status,
    label: ACTION_STATUS_META[status].label,
    color: ACTION_STATUS_META[status].color,
    count: statusCounts[status],
  }));

  const priorityOptions = useMemo(() => {
    const counts = countBy(actions, (action) => action.priority);
    return ACTION_PRIORITIES.map((priority) => ({
      value: priority,
      label: PRIORITY_META[priority].label,
      color: PRIORITY_META[priority].color,
      count: counts.get(priority) ?? 0,
    }));
  }, [actions]);

  const areaOptions = useMemo(() => {
    const counts = countBy(actions, (action) => action.areaId);
    return areas.map((area) => ({
      value: area.id,
      label: area.name,
      color: area.color,
      count: counts.get(area.id) ?? 0,
    }));
  }, [actions, areas]);

  const processOptions = useMemo(() => {
    const counts = countBy(actions, (action) => action.processId);
    return processes
      .filter(
        (process) =>
          areaFilter.length === 0 || areaFilter.includes(process.areaId),
      )
      .map((process) => ({
        value: process.id,
        label: process.name,
        icon: process.icon,
        color: areaById.get(process.areaId)?.color,
        count: counts.get(process.id) ?? 0,
      }));
  }, [actions, areaById, areaFilter, processes]);

  // Uma opção por pessoa (sem diferenciar maiúsculas), em ordem alfabética.
  const responsibleOptions = useMemo(() => {
    const options = new Map<string, { label: string; count: number }>();
    for (const action of actions) {
      for (const [key, name] of actionResponsibles(action)) {
        const option = options.get(key);
        if (option) option.count += 1;
        else options.set(key, { label: name, count: 1 });
      }
    }
    return [...options]
      .map(([value, option]) => ({ value, ...option }))
      .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }, [actions]);

  const stepOptions = useMemo(() => {
    const today = todayISO();
    return STEP_FILTERS.map((filter) => ({
      value: filter,
      ...STEP_FILTER_META[filter],
      count: actions.filter((action) => matchesStepFilter(action, filter, today)).length,
    }));
  }, [actions]);

  const filtered = useMemo(() => {
    void gridRevision;
    const today = todayISO();
    const term = search.trim().toLowerCase();

    const filters: PlanFilters = {
      term,
      areas: areaFilter,
      processes: processFilter,
      statuses: statusFilter,
      priorities: priorityFilter,
      responsibles: responsibleFilter,
      steps: stepFilter,
    };
    const matches = actions.filter(
      (action) =>
        filtersHiding(action, filters, today, areaById, processById).length === 0,
    );
    // Ordem padrão = urgência (igual aos cartões e ao quadro); o menu Ordenar
    // da grade continua podendo reordenar.
    return matches.sort(compareByUrgency);
  }, [
    actions,
    areaById,
    areaFilter,
    gridRevision,
    priorityFilter,
    processById,
    processFilter,
    responsibleFilter,
    search,
    statusFilter,
    stepFilter,
  ]);

  /** Filtros do painel recolhível do celular (a busca fica sempre à vista). */
  const panelFilterCount = [
    areaFilter.length > 0,
    processFilter.length > 0,
    statusFilter.length > 0,
    priorityFilter.length > 0,
    responsibleFilter.length > 0,
    stepFilter.length > 0,
  ].filter(Boolean).length;

  const filtersActive =
    search.trim() !== "" ||
    areaFilter.length > 0 ||
    processFilter.length > 0 ||
    statusFilter.length > 0 ||
    priorityFilter.length > 0 ||
    responsibleFilter.length > 0 ||
    stepFilter.length > 0;

  const handleExport = useCallback(
    (items: Action[]) => {
      exportActionsXlsx(items, areaById, processById).catch(() =>
        toast({
          title: "Não foi possível exportar",
          description: "Tente novamente em instantes.",
          type: "error",
        }),
      );
    },
    [areaById, processById, toast],
  );

  const handleDataChange = useCallback(
    (nextData: Action[], details: DataChangeDetails<Action>) => {
      if (details.reason === "add-rows" || details.reason === "delete-rows") {
        return;
      }

      const reverted = new Set<string>();
      const messages = new Set<string>();
      const changedColumns = new Map<string, Set<string>>();
      // Todas as linhas alteradas vão num único salvamento (colar 20 linhas = 1 PATCH).
      const updates: { id: string; input: ReturnType<typeof toActionInput> }[] = [];
      for (const change of details.changes) {
        const columns = changedColumns.get(change.rowId) ?? new Set<string>();
        columns.add(change.columnId);
        changedColumns.set(change.rowId, columns);
      }

      for (const [id, columns] of changedColumns) {
        const current = actionById.get(id);
        const next = nextData.find((action) => action.id === id);
        if (!current || !next) continue;

        // Ação de processo liberado como "só visualizar": descarta a edição.
        if (!canEditProcess(current.processId)) {
          messages.add(
            `A ação ${current.id} é de um processo que você só pode visualizar.`,
          );
          continue;
        }

        const input = toActionInput(next);
        // "Atrasada" não se escolhe (ex.: colada na grade): mantém o status salvo.
        if (next.status === "atrasada") {
          input.status = storedActionStatus(current.status);
        }

        // Campos obrigatórios nunca podem ficar vazios: se a edição (digitação,
        // Delete, recortar, colar ou desfazer) os esvaziar, volta o valor salvo.
        for (const field of REQUIRED_ACTION_FIELDS) {
          const value = input[field];
          const empty = Array.isArray(value) ? value.length === 0 : !String(value ?? "").trim();
          if (empty) {
            if (field === "responsibles") input.responsibles = current.responsibles;
            else input[field] = current[field];
            reverted.add(REQUIRED_FIELD_LABELS[field]);
          }
        }

        if (columns.has("processId")) {
          // Ao trocar o processo, a área acompanha a área do processo escolhido.
          const process = processes.find((item) => item.id === input.processId);
          if (process && !canEditProcess(process.id)) {
            input.processId = current.processId;
            input.areaId = current.areaId;
            messages.add("Você só pode mover a ação para processos que pode editar.");
          } else if (process) input.areaId = process.areaId;
        } else if (columns.has("areaId")) {
          // Ao trocar a área, mantém o processo só se ele pertencer à nova área.
          const process = processes.find((item) => item.id === input.processId);
          if (!process || process.areaId !== input.areaId) {
            const firstProcess = processes.find(
              (item) => item.areaId === input.areaId && canEditProcess(item.id),
            );
            if (firstProcess) {
              input.processId = firstProcess.id;
            } else {
              // Área sem processos deixaria o processo vazio: mantém a anterior.
              input.areaId = current.areaId;
              input.processId = current.processId;
              messages.add(
                "A área escolhida não tem processos cadastrados; a área anterior foi mantida.",
              );
            }
          }
        }

        // Perfis sem "update-due-date" não alteram o prazo (ex.: via colar/desfazer).
        if (!permissions.action.updateDueDate && input.dueDate !== current.dueDate) {
          input.dueDate = current.dueDate;
          messages.add("Seu perfil não altera o prazo de ações já cadastradas.");
        }

        if (
          input.startDate &&
          input.dueDate &&
          input.dueDate < input.startDate
        ) {
          input.startDate = current.startDate;
          input.dueDate = current.dueDate;
          messages.add("O prazo deve ser posterior à data de início.");
        }

        const invalidStep = stepsError(input);
        if (invalidStep) {
          input.startDate = current.startDate;
          input.dueDate = current.dueDate;
          messages.add(invalidStep);
        }

        if (input.steps.length > 0) {
          // Com etapas, o % e a conclusão vêm delas.
          const automatic = applySteps(input);
          if (
            input.progress !== automatic.progress ||
            input.status !== automatic.status
          ) {
            input.progress = automatic.progress;
            if (input.status !== automatic.status) input.status = current.status;
            messages.add(
              `O % e a conclusão da ação ${current.id} são calculados pelas etapas. Abra a ação para atualizá-las.`,
            );
          }
        } else if (columns.has("status") && input.status === "concluida") {
          input.progress = 100;
        }
        if (columns.has("progress") && input.steps.length === 0) {
          if (input.progress === 100) input.status = "concluida";
          else if (current.status === "concluida")
            input.status = "em-andamento";
        }

        updates.push({ id, input });
      }
      updateActions(updates);

      if (reverted.size > 0) {
        const fields = [...reverted].join(", ");
        messages.add(
          reverted.size === 1
            ? `O campo obrigatório ${fields} não pode ficar vazio.`
            : `Os campos obrigatórios ${fields} não podem ficar vazios.`,
        );
      }
      if (messages.size > 0) {
        // Os dados salvos podem ser idênticos aos anteriores (o React Query
        // mantém a mesma referência), então força a grade a ressincronizar.
        setGridRevision((revision) => revision + 1);
      }
      for (const message of messages) {
        toast({
          title: "Edição não aplicada",
          description: message,
          type: "error",
        });
      }
    },
    [
      actionById,
      canEditProcess,
      permissions.action.updateDueDate,
      processes,
      toast,
      updateActions,
    ],
  );

  const canMoveAction = useCallback(
    (action: Action) =>
      permissions.action.update && canEditProcess(action.processId),
    [canEditProcess, permissions.action.update],
  );

  /** Separa o que pode ser excluído do que é de processo só de visualização. */
  const requestDelete = useCallback(
    (targets: Action[]) => {
      if (targets.length === 0) return;
      setDeleteRequest({
        deletable: targets.filter((item) => canEditProcess(item.processId)),
        blocked: targets.filter((item) => !canEditProcess(item.processId)),
      });
    },
    [canEditProcess],
  );

  /** Quadro: soltar o cartão em outra coluna muda o status, com as regras da grade. */
  const handleMoveStatus = useCallback(
    (action: Action, status: ActionStatus) => {
      const deny = (description: string) =>
        toast({ title: "Status não alterado", description, type: "error" });

      if (!canMoveAction(action)) {
        deny(`A ação ${action.id} é de um processo que você só pode visualizar.`);
        return;
      }

      // "Atrasada" vem do prazo: a coluna não aceita cartões.
      if (!isManualActionStatus(status)) return;

      const input = toActionInput(action);
      input.status = status;
      const { steps } = input;
      if (steps.length > 0) {
        const done = steps.filter((step) => step.done).length;
        if (status === "concluida" && done < steps.length) {
          const missing = steps.length - done;
          deny(
            `A ação ${action.id} só é concluída pelas etapas: ${missing === 1 ? "falta 1 etapa" : `faltam ${missing} etapas`}. Abra a ação para marcá-las.`,
          );
          return;
        }
        if (status !== "concluida" && done === steps.length) {
          deny(
            `Todas as etapas da ação ${action.id} estão concluídas. Reabra uma etapa para mudar o status.`,
          );
          return;
        }
        if (status === "pendente" && done > 0) {
          deny(
            `A ação ${action.id} já tem etapas concluídas, então fica em andamento.`,
          );
          return;
        }
      } else if (status === "concluida") {
        input.progress = 100;
      }

      if (
        input.status !== storedActionStatus(action.status) ||
        input.progress !== action.progress
      ) {
        updateAction(action.id, input);
      }
      // Prazo vencido: o cartão continua em "Atrasada" com o novo status salvo.
      if (isActionOverdue(input)) {
        toast({
          title: `Ação ${action.id} continua atrasada`,
          description: `O status salvo agora é "${ACTION_STATUS_META[status].label}". Ela sai de "Atrasada" quando for concluída ou o prazo for ajustado.`,
        });
      }
    },
    [canMoveAction, toast, updateAction],
  );

  const columns = useMemo<ColumnDef<DataGridFeatures, Action>[]>(
    () => [
      getDataGridSelectColumn<Action>({ size: 44 }),
      {
        id: "id",
        accessorKey: "id",
        header: "ID",
        size: 92,
        minSize: 80,
        meta: { label: "ID" },
        cell: ({ row }) => {
          // Só visualização: cadeado e ID esmaecido antes de tentar editar.
          const editable = canMoveAction(row.original);
          return (
            <button
              type="button"
              data-slot="data-grid-cell-content"
              title={
                editable
                  ? `Editar ação ${row.original.id}`
                  : `Ver ação ${row.original.id} (só visualização)`
              }
              onClick={(event) => {
                event.stopPropagation();
                setDialog({ action: row.original });
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded text-xs font-bold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50",
                editable ? "text-primary" : "text-muted-foreground",
              )}
            >
              {editable ? null : (
                <Lock aria-hidden="true" className="size-3 shrink-0" />
              )}
              {row.original.id}
              {editable ? null : (
                <span className="sr-only"> (só visualização)</span>
              )}
            </button>
          );
        },
      },
      {
        id: "problem",
        accessorKey: "problem",
        header: "Problema / oportunidade",
        size: 260,
        minSize: 180,
        meta: { label: "Problema / oportunidade", variant: "long-text" },
      },
      {
        // O id precisa ser igual à chave do dado: a grade grava a edição em row[id].
        id: "areaId",
        accessorKey: "areaId",
        header: "Área",
        size: 150,
        minSize: 110,
        meta: {
          label: "Área",
          variant: "select",
          options: areas.map((area) => ({
            label: area.name,
            value: area.id,
            color: area.color,
          })),
        },
      },
      {
        id: "processId",
        accessorKey: "processId",
        header: "Processo",
        size: 220,
        minSize: 150,
        meta: {
          label: "Processo",
          variant: "select",
          options: processes.map((process) => ({
            label: process.name,
            value: process.id,
            // Ícone do processo (componente em cache por nome: estável entre renders)
            // e badge na cor da área.
            icon: getIcon(process.icon),
            color: areaById.get(process.areaId)?.color,
          })),
          // Só lista os processos da área da ação (se houver área definida).
          filterOption: (option, row) => {
            const areaId = (row as Action).areaId;
            if (!areaId) return true;
            return processById.get(option.value)?.areaId === areaId;
          },
        },
      },
      {
        id: "action",
        accessorKey: "action",
        header: "Ação proposta",
        size: 280,
        minSize: 180,
        meta: { label: "Ação proposta", variant: "long-text" },
      },
      {
        // Texto "Ana, Bruno": a grade grava o texto editado/colado em
        // row.responsibles e `toActionInput` o converte de volta em lista.
        id: "responsibles",
        accessorFn: (row) => formatResponsibles(row.responsibles),
        header: "Responsáveis",
        size: 180,
        minSize: 120,
        meta: { label: "Responsáveis", variant: "text" },
      },
      {
        id: "priority",
        accessorKey: "priority",
        header: "Prioridade",
        size: 110,
        minSize: 90,
        meta: {
          label: "Prioridade",
          variant: "select",
          options: ACTION_PRIORITIES.map((priority) => ({
            label: PRIORITY_META[priority].label,
            value: priority,
            color: PRIORITY_META[priority].color,
            icon: PRIORITY_ICONS[priority],
          })),
        },
      },
      {
        id: "startDate",
        accessorKey: "startDate",
        header: "Início",
        size: 110,
        minSize: 100,
        meta: { label: "Início", variant: "date" },
      },
      {
        id: "status",
        // Mostra o status exibido (prazo vencido = "Atrasada"); a edição grava
        // em `status` o que for escolhido, e só os status manuais são oferecidos.
        accessorFn: (action) => effectiveActionStatus(action),
        header: "Status",
        size: 130,
        minSize: 110,
        meta: {
          label: "Status",
          variant: "select",
          options: ACTION_STATUSES.map((status) => ({
            label: ACTION_STATUS_META[status].label,
            value: status,
            color: ACTION_STATUS_META[status].color,
          })),
          filterOption: (option) => isManualActionStatus(option.value),
        },
      },
      {
        id: "dueDate",
        accessorKey: "dueDate",
        header: "Prazo",
        size: 110,
        minSize: 100,
        enableCellEditing: permissions.action.updateDueDate,
        meta: { label: "Prazo", variant: "date" },
      },
      {
        id: "progress",
        accessorKey: "progress",
        header: "% concluído",
        size: 170,
        minSize: 140,
        meta: {
          label: "% concluído",
          variant: "number",
          min: 0,
          max: 100,
          step: 1,
          // "unit: percent" exibe 15 → "15%" sem multiplicar por 100
          // (diferente de style: "percent"). O valor editado continua 0–100.
          format: { style: "unit", unit: "percent", maximumFractionDigits: 0 },
        },
      },
      {
        id: "steps",
        // Texto da célula (ordenar, buscar e copiar); só se edita no formulário.
        accessorFn: (action) =>
          action.steps.length
            ? `${action.steps.filter((step) => step.done).length}/${action.steps.length}`
            : "",
        header: "Etapas",
        size: 220,
        minSize: 120,
        enableCellEditing: false,
        meta: { label: "Etapas" },
        cell: ({ row }) => {
          const { steps } = row.original;
          const next = nextStep(steps);
          const late = next ? isStepLate(next, todayISO()) : false;
          return (
            <button
              type="button"
              data-slot="data-grid-cell-content"
              title={`Ver etapas da ação ${row.original.id}`}
              onClick={(event) => {
                event.stopPropagation();
                setDialog({ action: row.original });
              }}
              className="truncate rounded text-xs outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {steps.length === 0 ? (
                <span className="text-muted-foreground">Sem etapas</span>
              ) : (
                <>
                  <span className="font-semibold tabular-nums">
                    {steps.filter((step) => step.done).length}/{steps.length}
                  </span>
                  {next ? (
                    <span className={late ? "font-semibold text-destructive" : undefined}>
                      {late ? " · atrasada " : " · prazo "}
                      {formatDate(next.dueDate)}
                    </span>
                  ) : null}
                </>
              )}
            </button>
          );
        },
      },
      getDataGridActionsColumn<Action>({
        // O menu da linha atua só na própria linha; a seleção tem a barra flutuante.
        actions: ({ row }) => {
          const action = row.original;
          const editable = canMoveAction(action);
          const deletable =
            permissions.action.delete && canEditProcess(action.processId);
          return (
            <>
              <DropdownMenuItem
                className="gap-2"
                onClick={() => {
                  // Abre o formulário depois que o menu termina de fechar,
                  // para o menu não devolver o foco ao gatilho e "brigar" com o diálogo.
                  requestAnimationFrame(() => setDialog({ action }));
                }}
              >
                {editable ? (
                  <Pencil className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
                {editable ? "Editar ação" : "Ver ação"}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleExport([action])}
                className="gap-2"
              >
                <FileSpreadsheet className="size-4" />
                Exportar esta ação
              </DropdownMenuItem>
              {deletable ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    className="gap-2"
                    onClick={() => requestDelete([action])}
                  >
                    <Trash2 className="size-4" />
                    Excluir ação
                  </DropdownMenuItem>
                </>
              ) : null}
            </>
          );
        },
        getAriaLabel: (row) => `Opções da ação ${row.original.id}`,
      }),
    ],
    [
      areaById,
      areas,
      canEditProcess,
      canMoveAction,
      handleExport,
      permissions.action.delete,
      permissions.action.updateDueDate,
      processById,
      processes,
      requestDelete,
    ],
  );

  const { table, ...dataGridProps } = useDataGrid({
    data: filtered,
    columns,
    onDataChange: handleDataChange,
    // Sem permissão de editar ações, a grade fica somente leitura.
    readOnly: !permissions.action.update,
    getRowId: (row) => row.id,
    initialState: {
      // Sem ordenação de coluna: vale a ordem de urgência de `filtered`.
      sorting: [],
      columnPinning: { start: ["select"], end: ["actions"] },
    },
  });

  // Lista (cartões, quadro e grade): onde "Ver ação" procura a ação.
  const listRef = useRef<HTMLDivElement>(null);
  const { dataGridRef, rowVirtualizerRef } = dataGridProps;

  // "Ver ação", depois dos filtros ajustados: rola até a ação e a realça.
  useEffect(() => {
    if (!reveal?.ready) return;
    const { id } = reveal;
    const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
    let frames = 0;
    let gridScrolled = false;
    let frame = 0;

    const attempt = () => {
      frames += 1;
      const container = listRef.current;
      // Cartões (celular) ou quadro: o item visível com o ID da ação.
      const item = container ? findActionItem(container, id) : undefined;
      if (item) {
        item.scrollIntoView({ block: "center", inline: "center", behavior });
        flashHighlight([item]);
        // Foco no que abre a ação: o título no cartão, o ID no quadro.
        (
          item.querySelector<HTMLElement>("[data-card-open]") ??
          item.querySelector<HTMLElement>("button")
        )?.focus({ preventScroll: true });
        return true;
      }
      // Tabela (desktop, virtualizada): rola até a linha e realça as células.
      const grid = dataGridRef.current;
      const rowIndex = table.getRowModel().rows.findIndex((row) => row.id === id);
      if (!grid || grid.offsetParent === null || rowIndex === -1) return false;
      if (!gridScrolled) {
        gridScrolled = true;
        grid.scrollIntoView({ block: "nearest", behavior });
        rowVirtualizerRef.current?.scrollToIndex(rowIndex, { align: "center" });
      }
      const cells = [
        ...grid.querySelectorAll<HTMLElement>(
          `[data-slot="data-grid-cell"][data-row-id="${CSS.escape(id)}"]`,
        ),
      ];
      if (cells.length === 0) return false;
      flashHighlight(cells);
      return true;
    };

    const run = () => {
      if (attempt() || frames >= REVEAL_MAX_FRAMES) {
        setReveal(null);
        return;
      }
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [dataGridRef, reveal, rowVirtualizerRef, table]);

  const subscribeRowSelection = useCallback(
    (onStoreChange: () => void) => {
      const subscription = table.atoms.rowSelection.subscribe(onStoreChange);
      return () => subscription.unsubscribe();
    },
    [table],
  );
  const getRowSelection = useCallback(
    () => table.atoms.rowSelection.get(),
    [table],
  );
  const rowSelection = useSyncExternalStore(
    subscribeRowSelection,
    getRowSelection,
    getRowSelection,
  );
  const selectedActions = getSelectedActions(rowSelection, actionById);

  /** Exclui com janela de desfazer: some na hora, vai ao servidor depois. */
  const confirmDelete = useCallback(
    (targets: Action[]) => {
      if (targets.length === 0) return;
      const pendingDelete = scheduleRemoveActions(
        targets.map((action) => action.id),
      );
      table.setRowSelection({});
      toast({
        title:
          targets.length === 1
            ? `Ação ${targets[0].id} excluída`
            : `${targets.length} ações excluídas`,
        type: "success",
        timeout: UNDO_DELETE_MS,
        action: {
          label: "Desfazer",
          onClick: () => {
            if (pendingDelete.undo()) {
              toast({
                title:
                  targets.length === 1
                    ? `Ação ${targets[0].id} restaurada`
                    : `${targets.length} ações restauradas`,
                type: "info",
              });
            } else {
              toast({
                title: "Não deu para desfazer",
                description: "A exclusão já foi enviada ao servidor.",
                type: "error",
              });
            }
          },
        },
      });
    },
    [scheduleRemoveActions, table, toast],
  );

  const actionBar =
    selectedActions.length > 0 ? (
      <div
        role="toolbar"
        aria-label="Ações para as linhas selecionadas"
        className="fixed inset-x-0 bottom-[calc(1.5rem+var(--bottom-nav-height))] z-50 mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-1 rounded-xl surface-navy bg-navy p-1.5 text-navy-foreground shadow-2xl ring-1 ring-white/10 animate-in fade-in-0 slide-in-from-bottom-4 duration-200"
      >
        <div className="flex items-center gap-2 py-1 pr-1 pl-3">
          <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-white/15 px-1.5 text-xs font-bold tabular-nums">
            {selectedActions.length}
          </span>
          <span className="text-sm font-medium whitespace-nowrap">
            {selectedActions.length === 1 ? "selecionada" : "selecionadas"}
          </span>
          <button
            type="button"
            aria-label="Limpar seleção"
            title="Limpar seleção"
            onClick={() => table.setRowSelection({})}
            className="flex size-6 items-center justify-center rounded-md text-navy-foreground/70 transition-colors outline-none hover:bg-white/10 hover:text-navy-foreground focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <X className="size-3.5" />
          </button>
        </div>

        <span aria-hidden="true" className="mx-1 h-6 w-px bg-white/15" />

        <Button
          size="sm"
          variant="ghost"
          className="gap-1.5 text-navy-foreground hover:bg-white/10 hover:text-navy-foreground"
          onClick={() => handleExport(selectedActions)}
        >
          <FileSpreadsheet className="size-4" />
          Exportar Excel
        </Button>
        {permissions.action.delete ? (
          <Button
            size="sm"
            variant="ghost"
            // Sobre o marinho, o vermelho cheio não tem contraste: texto claro
            // e só a tinta destrutiva no hover. O diálogo explica o que fica.
            className="gap-1.5 text-navy-foreground hover:bg-destructive/35 hover:text-navy-foreground"
            onClick={() => requestDelete(selectedActions)}
          >
            <Trash2 className="size-4" />
            Excluir
          </Button>
        ) : null}
      </div>
    ) : null;

  function clearFilters() {
    setSearch("");
    setAreaFilter([]);
    setProcessFilter([]);
    setStatusFilter([]);
    setPriorityFilter([]);
    setResponsibleFilter([]);
    setStepFilter([]);
  }

  function handleAreaChange(nextAreas: string[]) {
    setAreaFilter(nextAreas);
    if (nextAreas.length === 0) return;
    // Mantém só os processos que pertencem às áreas selecionadas.
    setProcessFilter((current) =>
      current.filter((processId) => {
        const process = processById.get(processId);
        return process ? nextAreas.includes(process.areaId) : false;
      }),
    );
  }

  // Antes da primeira resposta: esqueleto ou erro, nunca um plano vazio falso.
  if (!hydrated && loadState.state !== "ready") {
    return (
      <PanoramaShell title="Plano de Ação" titleHidden>
        {loadState.state === "loading" ? (
          <PlanSkeleton />
        ) : (
          <PlanLoadError
            retrying={loadState.state === "retrying"}
            onRetry={loadState.retry}
          />
        )}
      </PanoramaShell>
    );
  }

  // Com exatamente uma área / um processo no filtro, a nova ação já vem nele.
  const openNewAction = () =>
    setDialog({
      action: null,
      defaults: {
        areaId: areaFilter.length === 1 ? areaFilter[0] : undefined,
        processId: processFilter.length === 1 ? processFilter[0] : undefined,
      },
    });

  return (
    <PanoramaShell>
      {/* Título compacto com o total: a aba já diz a tela, o número dá a escala. */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="text-lg font-bold tracking-tight lg:text-xl">
            Plano de Ação
          </h1>
          <span className="text-sm text-muted-foreground tabular-nums">
            {actions.length} {actions.length === 1 ? "ação" : "ações"}
          </span>
        </div>
        {canCreateAction ? (
          <Button
            onClick={openNewAction}
            className="gap-1.5 bg-navy text-navy-foreground hover:bg-navy/90 max-lg:hidden"
          >
            <Plus className="size-4" />
            Nova ação
          </Button>
        ) : null}
      </div>

      <StepsAlert
        actions={actions}
        today={todayISO()}
        scrollOnMobile
        onOpenAction={(action) => setDialog({ action })}
        // Só troca o filtro de etapas; busca e demais filtros continuam.
        onShowAll={(filter) => setStepFilter([filter])}
      />

      {/* Resumo por urgência que também filtra (tiles no celular, chips no desktop). */}
      <StatusSummary
        // No Quadro, abaixo de lg, o seletor de colunas já mostra estas contagens.
        className={view === "quadro" ? "max-lg:hidden" : undefined}
        counts={statusCounts}
        value={statusFilter}
        onValueChange={(next) =>
          setStatusFilter(ACTION_STATUSES.filter((status) => next.includes(status)))
        }
      />

      <div
        ref={listRef}
        className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10"
      >
        <div
          role="group"
          aria-label="Busca, filtros e exibição"
          className="flex flex-col gap-2 border-b p-3"
        >
          {/* Linha 1: busca + visão/exportar (+ exibição da tabela). Linha 2: filtros. */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="search"
              className="relative w-full min-w-56 lg:w-auto lg:max-w-lg lg:flex-1"
            >
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por ID, problema, ação, responsável…"
                className="pl-9"
                aria-label="Buscar ações"
              />
            </div>

            <div className="flex w-full items-center gap-2 lg:ms-auto lg:w-auto">
              {view === "grade" ? (
                <div
                  role="group"
                  aria-label="Exibição da tabela"
                  className={cn(
                    "flex items-center gap-0.5 max-lg:hidden",
                    SUBTLE_TRIGGERS,
                  )}
                >
                  <span className="px-1 text-xs font-medium text-muted-foreground">
                    Exibição
                  </span>
                  <DataGridSortMenu table={table} />
                  <DataGridRowHeightMenu table={table} />
                  <DataGridViewMenu table={table} />
                  <Button
                    variant="ghost"
                    onClick={openShortcutsDialog}
                    title="Atalhos de teclado (Ctrl+/)"
                    className="gap-1.5"
                  >
                    <Keyboard className="text-muted-foreground" />
                    Atalhos
                  </Button>
                  <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />
                </div>
              ) : null}

              <ViewSwitch
                value={view}
                onValueChange={writeView}
                // No celular não há Quadro: o alternador sai e fica só a lista.
                className="flex-1 max-md:hidden lg:order-last lg:flex-none"
              />

              <Button
                variant="outline"
                aria-expanded={filtersOpen}
                aria-controls="action-filters"
                onClick={() => setFiltersOpen((open) => !open)}
                className="gap-1.5 max-md:flex-1 lg:hidden"
              >
                <SlidersHorizontal className="size-4" />
                {/* Em telas de 320px, só o ícone (e a contagem): a linha cabe inteira. */}
                <span className="max-[360px]:sr-only">Filtros</span>
                {panelFilterCount > 0 ? (
                  <span className="tabular-nums">({panelFilterCount})</span>
                ) : null}
              </Button>

              <Button
                variant="outline"
                disabled={filtered.length === 0}
                onClick={() => handleExport(filtered)}
                title={
                  filtersActive
                    ? `Exportar as ${filtered.length} ações filtradas (Excel)`
                    : "Exportar o plano (Excel)"
                }
                className="gap-1.5"
              >
                <FileSpreadsheet className="size-4" />
                <span className="max-sm:sr-only">Exportar</span>
              </Button>
            </div>
          </div>

          <div
            id="action-filters"
            className={cn(
              "flex flex-wrap items-center gap-2",
              // Recolhido no celular: sobra só o resultado / "Limpar filtros".
              !filtersOpen && "max-lg:*:not-data-[filter-summary]:hidden",
              !filtersOpen && !filtersActive && "max-lg:hidden",
            )}
          >
            <FacetedFilter
              label="Área"
              allLabel="Todas as áreas"
              searchPlaceholder="Buscar área…"
              emptyText="Nenhuma área encontrada."
              options={areaOptions}
              value={areaFilter}
              onValueChange={handleAreaChange}
              className="w-full sm:w-48 sm:shrink-0"
            />

            <FacetedFilter
              label="Processo"
              allLabel="Todos os processos"
              searchPlaceholder="Buscar processo…"
              emptyText="Nenhum processo encontrado."
              options={processOptions}
              value={processFilter}
              onValueChange={setProcessFilter}
              className="w-full sm:w-56 sm:shrink-0"
            />

            <FacetedFilter
              label="Status"
              allLabel="Todos os status"
              searchPlaceholder="Buscar status…"
              emptyText="Nenhum status encontrado."
              options={statusOptions}
              value={statusFilter}
              onValueChange={(next) =>
                setStatusFilter(
                  ACTION_STATUSES.filter((status) => next.includes(status)),
                )
              }
              className="w-full sm:w-48 sm:shrink-0"
            />

            <FacetedFilter
              label="Prioridade"
              allLabel="Todas as prioridades"
              searchPlaceholder="Buscar prioridade…"
              emptyText="Nenhuma prioridade encontrada."
              options={priorityOptions}
              value={priorityFilter}
              onValueChange={(next) =>
                setPriorityFilter(
                  ACTION_PRIORITIES.filter((priority) => next.includes(priority)),
                )
              }
              className="w-full sm:w-52 sm:shrink-0"
            />

            <FacetedFilter
              label="Responsável"
              allLabel="Todos os responsáveis"
              searchPlaceholder="Buscar responsável…"
              emptyText="Nenhum responsável encontrado."
              options={responsibleOptions}
              value={responsibleFilter}
              onValueChange={setResponsibleFilter}
              className="w-full sm:w-56 sm:shrink-0"
            />

            <FacetedFilter
              label="Etapas"
              allLabel="Todas as etapas"
              searchPlaceholder="Buscar situação…"
              emptyText="Nenhuma situação encontrada."
              options={stepOptions}
              value={stepFilter}
              onValueChange={(next) =>
                setStepFilter(STEP_FILTERS.filter((filter) => next.includes(filter)))
              }
              className="w-full sm:w-60 sm:shrink-0"
            />

            {filtersActive ? (
              <div
                data-filter-summary=""
                className="flex items-center gap-1 text-xs text-muted-foreground"
              >
                <span
                  className="whitespace-nowrap tabular-nums"
                  aria-live="polite"
                >
                  {filtered.length}{" "}
                  {filtered.length === 1
                    ? "ação encontrada"
                    : "ações encontradas"}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="gap-1 text-primary hover:text-primary"
                >
                  <X className="size-3.5" />
                  Limpar filtros
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {view === "grade" ? <DataGridKeyboardShortcuts /> : null}

        {actions.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
            <p className="text-base font-semibold">Nenhuma ação no plano ainda.</p>
            <p className="max-w-2xl text-sm text-muted-foreground">
              {canCreateAction
                ? "Cadastre a primeira ação para acompanhar responsáveis, prazos e etapas."
                : "Quando houver ações nos processos que você acompanha, elas aparecem aqui."}
            </p>
            {canCreateAction ? (
              <Button
                onClick={openNewAction}
                className="gap-1.5 bg-navy text-navy-foreground hover:bg-navy/90"
              >
                <Plus className="size-4" />
                Nova ação
              </Button>
            ) : null}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
            <p className="text-base font-semibold">
              Nenhuma ação para estes filtros.
            </p>
            <p className="max-w-2xl text-sm text-muted-foreground">
              O plano tem {actions.length}{" "}
              {actions.length === 1 ? "ação" : "ações"}; mude ou limpe os
              filtros para vê-las.
            </p>
            <Button variant="outline" onClick={clearFilters} className="gap-1.5">
              <X className="size-4" />
              Limpar filtros
            </Button>
          </div>
        ) : view === "quadro" ? (
          <ActionKanban
            actions={filtered}
            today={todayISO()}
            areaById={areaById}
            processById={processById}
            canMove={canMoveAction}
            onMove={handleMoveStatus}
            onOpenAction={(action) => setDialog({ action })}
            columnMaxHeight={gridHeight}
          />
        ) : (
          <>
            {/* Cartões até lg (mesmo ponto em que a barra de abas do rodapé some). */}
            <ActionCards
              actions={filtered}
              areaById={areaById}
              processById={processById}
              onOpenAction={(action) => setDialog({ action })}
              // Status rápido no card: mesmas regras e avisos do Quadro.
              canEdit={canMoveAction}
              onChangeStatus={handleMoveStatus}
              className="lg:hidden"
            />
            <div className="max-lg:hidden">
              <DataGrid
                {...dataGridProps}
                table={table}
                aria-label="Ações do plano"
                height={gridHeight}
                stretchColumns
                actionBar={actionBar}
                className="rounded-none border-0"
              />
            </div>
          </>
        )}
      </div>

      {/* Celular: criar fica sempre ao alcance do polegar, acima da barra. */}
      {canCreateAction ? (
        <>
          {/* No Quadro, as colunas já reservam o espaço do botão. */}
          {view === "quadro" ? null : (
            <div aria-hidden="true" className="h-14 lg:hidden" />
          )}
          <Button
            onClick={openNewAction}
            className="fixed right-4 bottom-[calc(1rem+var(--bottom-nav-height))] z-40 h-12 gap-1.5 rounded-full bg-navy px-5 text-navy-foreground shadow-lg hover:bg-navy/90 lg:hidden"
          >
            <Plus className="size-5" />
            Nova ação
          </Button>
        </>
      ) : null}

      <ActionDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
        action={dialog?.action ?? null}
        defaultAreaId={dialog?.defaults?.areaId}
        defaultProcessId={dialog?.defaults?.processId}
        onRequestReopen={reopenDialog}
        onViewAction={viewAction}
      />

      <DeleteActionsDialog
        request={deleteRequest}
        onOpenChange={(open) => {
          if (!open) setDeleteRequest(null);
        }}
        onConfirm={confirmDelete}
      />
    </PanoramaShell>
  );
}
