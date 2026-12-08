/** IDs livres: status e dimensões vêm do catálogo editável do administrador. */
export type ProcessStatus = string;

export type Dimension = string;

export type ActionPriority = "alta" | "media" | "baixa";

export type ActionStatus =
  | "pendente"
  | "em-andamento"
  | "concluida"
  | "atrasada";

export type Area = {
  id: string;
  name: string;
  color: string;
};

/**
 * Só a estrutura do Panorama (nomes, cores e vínculos), sem status nem Plano de
 * Ação: é o que telas como a de usuários precisam. Rota `/api/panorama/structure`.
 */
export type PanoramaStructure = {
  areas: Area[];
  processes: Pick<Process, "id" | "areaId" | "name" | "icon">[];
};

export type Process = {
  id: string;
  name: string;
  areaId: string;
  status: ProcessStatus;
  dimensions: Dimension[];
  icon: string;
  manager: string;
  scope: string;
  updatedAt: string;
};

/** Etapa de uma ação, com prazo próprio. */
export type ActionStep = {
  id: string;
  title: string;
  /** Lista vazia = os responsáveis da ação. */
  responsibles: string[];
  dueDate: string;
  done: boolean;
  notes: string;
};

export type Action = {
  id: string;
  processId: string;
  areaId: string;
  problem: string;
  action: string;
  responsibles: string[];
  priority: ActionPriority;
  status: ActionStatus;
  startDate: string;
  dueDate: string;
  progress: number;
  notes: string;
  steps: ActionStep[];
  createdAt: string;
};

export type PanoramaData = {
  areas: Area[];
  processes: Process[];
  actions: Action[];
  updatedAt: string;
};

/** Registro do catálogo de status operacional (tabela operational_status). */
export type OperationalStatus = {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  hex: string;
  icon: string;
  order: number;
};

/** Registro do catálogo de dimensões (tabela support_dimension). */
export type SupportDimension = {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
  order: number;
};

export type PanoramaMeta = {
  statuses: OperationalStatus[];
  dimensions: SupportDimension[];
};

export type ProcessInput = {
  name: string;
  areaId: string;
  status: ProcessStatus;
  dimensions: Dimension[];
  icon: string;
  manager: string;
  scope: string;
};

export type AreaInput = {
  name: string;
  color: string;
};

export type ActionInput = {
  processId: string;
  areaId: string;
  problem: string;
  action: string;
  responsibles: string[];
  priority: ActionPriority;
  status: ActionStatus;
  startDate: string;
  dueDate: string;
  progress: number;
  notes: string;
  steps: ActionStep[];
};

export const PROCESS_STATUSES: ProcessStatus[] = [
  "critico",
  "alerta",
  "estruturando",
  "funcionando",
];

export const DIMENSIONS: Dimension[] = ["pe", "pr", "t"];

export type StatusMeta = {
  label: string;
  shortLabel: string;
  description: string;
  hex: string;
  icon: string;
  chipClass: string;
  solidClass: string;
  textClass: string;
  borderClass: string;
};

/** Metadados padrão, usados apenas como fallback quando o catálogo não trouxer o ID. */
export const STATUS_META: Record<string, StatusMeta> = {
  critico: {
    label: "Crítico",
    shortLabel: "Crítico",
    description: "Interrupção ou alto impacto no processo",
    hex: "#dc2626",
    icon: "circle-x",
    chipClass: "bg-red-100 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30",
    solidClass: "bg-red-600 text-white",
    textClass: "text-red-600 dark:text-red-400",
    borderClass: "border-red-500",
  },
  alerta: {
    label: "Em alerta",
    shortLabel: "Em alerta",
    description: "Risco ou desvio que requer atenção",
    hex: "#f59e0b",
    icon: "triangle-alert",
    chipClass: "bg-amber-100 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
    solidClass: "bg-amber-500 text-white",
    textClass: "text-amber-600 dark:text-amber-400",
    borderClass: "border-amber-500",
  },
  estruturando: {
    label: "Estruturando",
    shortLabel: "Estruturando",
    description: "Em estruturação ou implantação",
    hex: "#0284c7",
    icon: "info",
    chipClass: "bg-sky-100 text-sky-800 ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
    solidClass: "bg-sky-600 text-white",
    textClass: "text-sky-600 dark:text-sky-400",
    borderClass: "border-sky-500",
  },
  funcionando: {
    label: "Funcionando",
    shortLabel: "Funcionando",
    description: "Operando conforme o esperado",
    hex: "#16a34a",
    icon: "circle-check",
    chipClass: "bg-emerald-100 text-emerald-800 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
    solidClass: "bg-emerald-600 text-white",
    textClass: "text-emerald-600 dark:text-emerald-400",
    borderClass: "border-emerald-500",
  },
};

export type DimensionMeta = {
  label: string;
  shortLabel: string;
  description: string;
  icon: string;
};

/** Metadados padrão, usados apenas como fallback quando o catálogo não trouxer o ID. */
export const DIMENSION_META: Record<string, DimensionMeta> = {
  pe: {
    label: "Pessoas",
    shortLabel: "Pe",
    description: "Envolvimento de pessoas, capacitação e rotina",
    icon: "users",
  },
  pr: {
    label: "Processo",
    shortLabel: "Pr",
    description: "Fluxo, regras e padronização do processo",
    icon: "refresh-cw",
  },
  t: {
    label: "Tecnologia",
    shortLabel: "T",
    description: "Sistemas e automações envolvidos (ERP / GoBrax)",
    icon: "cpu",
  },
};

export const PRIORITY_META: Record<
  ActionPriority,
  { label: string; className: string; color: string }
> = {
  alta: {
    label: "Alta",
    color: "#dc2626",
    className: "bg-red-100 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30",
  },
  media: {
    label: "Média",
    color: "#d97706",
    className: "bg-amber-100 text-amber-800 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
  },
  baixa: {
    label: "Baixa",
    color: "#64748b",
    className: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-500/20 dark:text-slate-300 dark:ring-slate-500/30",
  },
};

export const ACTION_STATUS_META: Record<
  ActionStatus,
  { label: string; className: string; barClass: string; color: string }
> = {
  pendente: {
    label: "Pendente",
    color: "#64748b",
    className: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-500/20 dark:text-slate-300 dark:ring-slate-500/30",
    barClass: "bg-slate-400",
  },
  "em-andamento": {
    label: "Em andamento",
    color: "#0284c7",
    className: "bg-sky-100 text-sky-800 ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30",
    barClass: "bg-sky-600",
  },
  concluida: {
    label: "Concluída",
    color: "#059669",
    className: "bg-emerald-100 text-emerald-800 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
    barClass: "bg-emerald-600",
  },
  atrasada: {
    label: "Atrasada",
    color: "#dc2626",
    className: "bg-red-100 text-red-700 ring-red-200 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30",
    barClass: "bg-red-600",
  },
};

/**
 * Todos os status exibíveis. "atrasada" é derivado do prazo (`effectiveActionStatus`)
 * e não é mais gravado; continua aqui para filtros, selos e para o servidor aceitar
 * registros antigos. Para o que o usuário escolhe, use `MANUAL_ACTION_STATUSES`.
 */
export const ACTION_STATUSES: ActionStatus[] = [
  "pendente",
  "em-andamento",
  "concluida",
  "atrasada",
];

export const ACTION_PRIORITIES: ActionPriority[] = ["alta", "media", "baixa"];
