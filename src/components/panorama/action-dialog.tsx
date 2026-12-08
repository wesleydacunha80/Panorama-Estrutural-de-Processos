"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronDown, History, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ActionStepsField } from "@/components/panorama/action-steps-field";
import { ResponsiblesField } from "@/components/panorama/responsibles-field";
import { fillStepResponsibles, formatResponsibles } from "@/lib/panorama/responsibles";
import { ActionHistory } from "@/components/panorama/history/action-history";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api";
import { statusInfo } from "@/lib/panorama/lookup";
import { UNDO_DELETE_MS, usePanorama } from "@/lib/panorama/store";
import {
  daysUntil,
  deadlineLabel,
  formatDate,
  pluralize,
  todayISO,
} from "@/lib/panorama/format";
import { applySteps, stepDueDateError } from "@/lib/panorama/steps";
import {
  MANUAL_ACTION_STATUSES,
  isActionOverdue,
  storedActionStatus,
} from "@/lib/panorama/action-status";
import {
  ACTION_PRIORITIES,
  ACTION_STATUS_META,
  PRIORITY_META,
  type Action,
  type ActionInput,
  type ActionPriority,
  type ActionStatus,
  type ActionStep,
  type Area,
  type Process,
} from "@/lib/panorama/types";

/** Prioridade de uma ação nova e valor usado se o seletor vier vazio. */
const DEFAULT_PRIORITY: ActionPriority = "media";

/**
 * Ao sair de "Concluída" para "Em andamento" com 100%, o % cai para 90: a ação
 * continua quase pronta (o trabalho feito não some), mas deixa de parecer concluída.
 */
const REOPENED_PROGRESS = 90;

const DATE_ORDER_ERROR = "O prazo não pode ser antes do início.";

/** Valores editáveis do formulário (também o formato do rascunho). */
type FormValues = {
  areaId: string;
  processId: string;
  problem: string;
  actionText: string;
  responsibles: string[];
  priority: ActionPriority;
  status: ActionStatus;
  startDate: string;
  dueDate: string;
  progress: number;
  notes: string;
  steps: ActionStep[];
};

type FieldKey = keyof FormValues;

/**
 * Rascunhos de envios recusados pelo servidor, por ação (`id`) ou "new".
 * Fica no módulo para sobreviver ao fechamento do diálogo; volta na próxima
 * abertura do formulário da mesma ação e é apagado ao ser restaurado.
 */
const drafts = new Map<string, { values: FormValues; action: Action | null }>();

function draftKeyOf(action: Action | null) {
  return action?.id ?? "new";
}

function initialValues({
  action,
  areas,
  processes,
  defaultAreaId,
  defaultProcessId,
}: {
  action: Action | null;
  areas: Area[];
  processes: Process[];
  defaultAreaId?: string;
  defaultProcessId?: string;
}): FormValues {
  const defaultProcess =
    processes.find((item) => item.id === defaultProcessId) ?? null;
  // Sem contexto, área e processo começam vazios; só uma opção possível já vem marcada.
  const areaId =
    action?.areaId ??
    defaultAreaId ??
    defaultProcess?.areaId ??
    (areas.length === 1 ? areas[0].id : "");
  const areaProcesses = processes.filter((item) => item.areaId === areaId);
  const processId =
    action?.processId ??
    defaultProcess?.id ??
    (areaProcesses.length === 1 ? areaProcesses[0].id : "");

  return {
    areaId,
    processId,
    problem: action?.problem ?? "",
    actionText: action?.action ?? "",
    responsibles: action?.responsibles ?? [],
    priority: action?.priority ?? DEFAULT_PRIORITY,
    // "Atrasada" vem do prazo: o diálogo edita só o status salvo (legado vira "em andamento").
    status: action ? storedActionStatus(action.status) : "pendente",
    startDate: action?.startDate ?? todayISO(),
    // Ação nova: prazo é escolha obrigatória, sem valor sugerido.
    dueDate: action?.dueDate ?? "",
    progress: action?.progress ?? 0,
    notes: action?.notes ?? "",
    steps: action?.steps ?? [],
  };
}

function sameValues(a: FormValues, b: FormValues) {
  return (
    a.areaId === b.areaId &&
    a.processId === b.processId &&
    a.problem === b.problem &&
    a.actionText === b.actionText &&
    a.responsibles.join("\n") === b.responsibles.join("\n") &&
    a.priority === b.priority &&
    a.status === b.status &&
    a.startDate === b.startDate &&
    a.dueDate === b.dueDate &&
    a.progress === b.progress &&
    a.notes === b.notes &&
    (a.steps === b.steps || JSON.stringify(a.steps) === JSON.stringify(b.steps))
  );
}

/** Erros dos campos da ação (as etapas são validadas à parte). */
function validate(
  values: FormValues,
  { requireDueDate }: { requireDueDate: boolean },
): Partial<Record<FieldKey, string>> {
  const errors: Partial<Record<FieldKey, string>> = {};
  if (!values.areaId) errors.areaId = "Selecione a área.";
  if (!values.processId) errors.processId = "Selecione o processo.";
  if (!values.problem.trim())
    errors.problem = "Descreva o problema ou oportunidade.";
  if (!values.actionText.trim()) errors.actionText = "Descreva a ação proposta.";
  if (!values.responsibles.length)
    errors.responsibles = "Informe ao menos um responsável pela ação.";
  if (requireDueDate && !values.dueDate) errors.dueDate = "Informe o prazo.";
  if (values.startDate && values.dueDate && values.dueDate < values.startDate) {
    errors.dueDate = DATE_ORDER_ERROR;
    errors.startDate = DATE_ORDER_ERROR;
  }
  return errors;
}

/** Ordem dos campos obrigatórios na tela, para o foco inicial. */
const REQUIRED_FOCUS_ORDER: [FieldKey, string][] = [
  ["areaId", "action-area"],
  ["processId", "action-process"],
  ["problem", "action-problem"],
  ["actionText", "action-plan"],
  ["responsibles", "action-responsible"],
  ["dueDate", "action-due"],
];

/** Id do texto de erro de um campo (ligado ao campo por `aria-describedby`). */
function errorId(fieldId: string) {
  return `${fieldId}-error`;
}

/** Junta ids de descrição, ignorando os vazios. */
function describedBy(...ids: (string | false | null | undefined)[]) {
  const value = ids.filter(Boolean).join(" ");
  return value || undefined;
}

function excerpt(text: string, max = 90) {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function subscribeNothing() {
  return () => {};
}

function isApplePlatform() {
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

function FieldError({ id, children }: { id: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <p id={errorId(id)} className="text-xs text-destructive">
      {children}
    </p>
  );
}

/** Asterisco de obrigatório: neutro (não é erro) e oculto do leitor de tela, que usa `aria-required`. */
function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-muted-foreground">
      *
    </span>
  );
}

/** Ponto de cor de status/prioridade (Signal Only Rule: cor só para sinal). */
function Dot({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      className="size-2 shrink-0 rounded-full"
      style={{ backgroundColor: color }}
    />
  );
}

/** Chip no padrão do DESIGN.md (11px semibold, rounded-md, tinta + anel interno). */
function Chip({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] leading-none font-semibold whitespace-nowrap tabular-nums ring-1 ring-inset",
        className,
      )}
    >
      {children}
    </span>
  );
}

function OverdueChip({ label }: { label: string }) {
  return (
    <Chip className={ACTION_STATUS_META.atrasada.className}>
      <CalendarClock aria-hidden="true" className="size-3" />
      {label}
    </Chip>
  );
}

function FormSection({
  id,
  title,
  className,
  children,
}: {
  id: string;
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn("grid min-w-0 gap-3 pt-1 *:min-w-0", className)}
    >
      <h3 id={id} className="text-xs font-semibold text-muted-foreground">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Par rótulo/valor do modo leitura. */
function ReadField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("grid min-w-0 gap-1", className)}>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm break-words whitespace-pre-wrap text-foreground">
        {children}
      </dd>
    </div>
  );
}

function Empty() {
  return <span className="text-muted-foreground">Não informado</span>;
}

export function ActionDialog({
  open,
  onOpenChange,
  action,
  defaultProcessId,
  defaultAreaId,
  onRequestReopen,
  onViewAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action: Action | null;
  defaultProcessId?: string;
  defaultAreaId?: string;
  /** Reabre o formulário (com o rascunho) a partir do aviso de falha ao salvar. */
  onRequestReopen?: (action: Action | null) => void;
  /** Mostra a ação salva a partir do aviso de sucesso ("Ver ação"). */
  onViewAction?: (id: string) => void;
}) {
  const {
    areas: allAreas,
    processes: allProcesses,
    actions: allActions,
    statuses,
    addAction,
    updateAction,
    scheduleRemoveActions,
    permissions,
    canEditProcess,
  } = usePanorama();
  // Ação de processo liberado como "só visualizar" abre em modo leitura.
  const editableAction = !action || canEditProcess(action.processId);
  const canSave = action
    ? permissions.action.update && editableAction
    : permissions.action.create;
  // Sem permissão de salvar, o diálogo mostra só os valores (consulta).
  const readOnly = !canSave;
  // Ao salvar, só oferece processos (e áreas) com nível "Editar".
  const processes = useMemo(
    () =>
      canSave ? allProcesses.filter((item) => canEditProcess(item.id)) : allProcesses,
    [allProcesses, canEditProcess, canSave],
  );
  const areas = useMemo(
    () =>
      canSave
        ? allAreas.filter((area) => processes.some((item) => item.areaId === area.id))
        : allAreas,
    [allAreas, canSave, processes],
  );
  // Prazo de uma ação já cadastrada: só perfis com "update-due-date".
  const dueDateLocked = Boolean(action) && !permissions.action.updateDueDate;
  const { toast } = useToast();
  const isApple = useSyncExternalStore(subscribeNothing, isApplePlatform, () => false);

  const [values, setValues] = useState<FormValues>(() =>
    initialValues({ action, areas, processes, defaultAreaId, defaultProcessId }),
  );
  // Valores da abertura (sem rascunho), para saber se algo mudou.
  const [snapshot, setSnapshot] = useState<FormValues>(values);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  // Depois da 1ª tentativa de salvar, os campos revalidam ao perder o foco.
  const [attempted, setAttempted] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  // Só no celular: ao criar, os campos com valor padrão começam recolhidos.
  const [showDetails, setShowDetails] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const formKey = `${open ? "open" : "closed"}:${action?.id ?? "new"}:${
    defaultProcessId ?? ""
  }:${defaultAreaId ?? ""}`;
  const lastKey = useRef("");

  useEffect(() => {
    if (!open) {
      // Ao reabrir, recarrega os dados salvos (descarta o que foi cancelado).
      lastKey.current = "";
      return;
    }
    if (lastKey.current === formKey) return;
    lastKey.current = formKey;

    const initial = initialValues({
      action,
      areas,
      processes,
      defaultAreaId,
      defaultProcessId,
    });
    const key = draftKeyOf(action);
    const draft = canSave ? drafts.get(key) : undefined;
    if (draft) drafts.delete(key);

    setSnapshot(initial);
    setValues(draft?.values ?? initial);
    setRestoredDraft(Boolean(draft));
    setProgressText(null);
    setStepErrors({});
    setErrors({});
    setAttempted(false);
    setConfirmOpen(false);
    setConfirmDiscardOpen(false);
    setShowDetails(Boolean(action) || Boolean(draft));
  }, [action, areas, canSave, defaultAreaId, defaultProcessId, formKey, open, processes]);

  const {
    areaId,
    processId,
    problem,
    actionText,
    responsibles,
    priority,
    status,
    startDate,
    dueDate,
    progress,
    notes,
    steps,
  } = values;

  // Todos os usuários ativos (sugestão; o nome continua livre). A área só vale
  // para o servidor conferir a permissão de edição.
  const areaUsers = useQuery({
    queryKey: ["panorama-responsaveis", areaId],
    queryFn: async () => {
      const response = await apiFetch(
        `/api/panorama/responsaveis?area=${encodeURIComponent(areaId)}`,
        { cache: "no-store" },
      );
      if (!response.ok) return [];
      const payload = (await response.json()) as { names: string[] };
      return payload.names;
    },
    enabled: open && canSave && Boolean(areaId),
    staleTime: 5 * 60_000,
  });

  // Usuários do sistema primeiro; depois os demais nomes já usados nas ações.
  // Únicos sem diferenciar maiúsculas, cada grupo em ordem alfabética.
  const responsibleOptions = useMemo(() => {
    const byKey = new Map<string, { name: string; registered: boolean }>();
    const add = (raw: string, registered: boolean) => {
      const name = raw.trim();
      const key = name.toLocaleLowerCase("pt-BR");
      if (name && !byKey.has(key)) byKey.set(key, { name, registered });
    };
    for (const name of areaUsers.data ?? []) add(name, true);
    for (const item of allActions) {
      for (const name of item.responsibles) add(name, false);
      for (const step of item.steps) for (const name of step.responsibles) add(name, false);
    }
    return [...byKey.values()].sort(
      (a, b) =>
        Number(b.registered) - Number(a.registered) ||
        a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }),
    );
  }, [allActions, areaUsers.data]);

  const areaProcesses = processes.filter((process) => process.areaId === areaId);
  const currentProcess = allProcesses.find((item) => item.id === processId);
  const currentArea = allAreas.find((item) => item.id === areaId);

  const hasSteps = steps.length > 0;
  const allStepsDone = hasSteps && steps.every((step) => step.done);
  // Com etapas em aberto, a ação só conclui por elas.
  const conclusionBlocked = hasSteps && !allStepsDone;

  const today = todayISO();
  const overdueLabel =
    action && isActionOverdue({ status, dueDate }, today)
      ? deadlineLabel(daysUntil(dueDate, today))
      : null;

  const isDirty = !sameValues(values, snapshot);

  /** Remove o erro dos campos informados (cada campo limpa o próprio erro ao mudar). */
  function clearErrors(keys: FieldKey[]) {
    setErrors((previous) => {
      if (!keys.some((key) => previous[key])) return previous;
      const next = { ...previous };
      for (const key of keys) delete next[key];
      return next;
    });
  }

  function update(patch: Partial<FormValues>) {
    setValues((previous) => ({ ...previous, ...patch }));
    const keys = Object.keys(patch) as FieldKey[];
    // Mudar uma das datas pode resolver o erro de ordem das duas.
    if (keys.includes("startDate") || keys.includes("dueDate")) {
      keys.push("startDate", "dueDate");
    }
    clearErrors(keys);
  }

  /** Revalida campos ao sair deles, só depois da 1ª tentativa de salvar. */
  function revalidate(keys: FieldKey[]) {
    if (!attempted) return;
    const next = validate(values, { requireDueDate: !dueDateLocked });
    setErrors((previous) => {
      const merged = { ...previous };
      for (const key of keys) {
        if (next[key]) merged[key] = next[key];
        else delete merged[key];
      }
      return merged;
    });
  }

  function handleAreaChange(nextAreaId: string) {
    const current = processes.find((item) => item.id === processId);
    if (current && current.areaId === nextAreaId) {
      update({ areaId: nextAreaId });
      return;
    }
    // Processo de outra área não vale mais; com um único processo, já vem marcado.
    const options = processes.filter((item) => item.areaId === nextAreaId);
    update({
      areaId: nextAreaId,
      processId: options.length === 1 ? options[0].id : "",
    });
  }

  function handleStatusChange(nextStatus: ActionStatus) {
    if (hasSteps) {
      // Com etapas, o % vem delas.
      update({ status: nextStatus });
      return;
    }
    let nextProgress = progress;
    if (nextStatus === "concluida") nextProgress = 100;
    else if (nextStatus === "pendente") nextProgress = 0;
    else if (progress >= 100) nextProgress = REOPENED_PROGRESS;
    setProgressText(null);
    update({ status: nextStatus, progress: nextProgress });
  }

  function handleProgressChange(raw: number) {
    if (!Number.isFinite(raw)) return;
    const nextProgress = Math.min(100, Math.max(0, Math.round(raw)));
    let nextStatus = status;
    if (nextProgress === 100 && !conclusionBlocked) nextStatus = "concluida";
    else if (nextProgress < 100 && status === "concluida")
      nextStatus = nextProgress === 0 ? "pendente" : "em-andamento";
    else if (nextProgress > 0 && status === "pendente") nextStatus = "em-andamento";
    update({ progress: nextProgress, status: nextStatus });
  }

  function handleStepsChange(nextSteps: ActionStep[]) {
    setStepErrors({});
    // Com etapas, o % e a conclusão da ação vêm delas.
    const next = applySteps({ steps: nextSteps, progress, status });
    setProgressText(null);
    update({ steps: nextSteps, progress: next.progress, status: next.status });
  }

  function requestClose() {
    // Fechar com alterações não salvas (tocar fora, Esc, Cancelar) pede confirmação.
    if (canSave && isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onOpenChange(false);
  }

  /** Leva o foco (e a rolagem) ao primeiro campo com erro. */
  function focusFirstError() {
    requestAnimationFrame(() => {
      const field = contentRef.current?.querySelector<HTMLElement>(
        '[aria-invalid="true"]',
      );
      if (!field) return;
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      field.focus({ preventScroll: true });
      field.scrollIntoView({
        block: "center",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    });
  }

  function handleSave() {
    // `open` falso = janela fechando: ignora o segundo clique.
    if (!open || !canSave) return;
    // Edição sem mudanças: só fecha.
    if (action && !isDirty) {
      onOpenChange(false);
      return;
    }

    setAttempted(true);
    const nextErrors = validate(values, { requireDueDate: !dueDateLocked });
    const nextStepErrors: Record<string, string> = {};
    for (const step of steps) {
      const error = step.title.trim()
        ? stepDueDateError(step, { startDate, dueDate })
        : "Informe o nome da etapa.";
      if (error) nextStepErrors[step.id] = error;
    }

    setErrors(nextErrors);
    setStepErrors(nextStepErrors);
    if (Object.keys(nextErrors).length > 0 || Object.keys(nextStepErrors).length > 0) {
      // No celular, Início e etapas podem estar recolhidos.
      if (nextErrors.startDate || Object.keys(nextStepErrors).length > 0) {
        setShowDetails(true);
      }
      focusFirstError();
      return;
    }

    const input: ActionInput = {
      areaId,
      processId,
      problem: problem.trim(),
      action: actionText.trim(),
      responsibles,
      priority,
      status,
      startDate,
      // Garante que o prazo não muda mesmo se o campo for manipulado.
      dueDate: dueDateLocked && action ? action.dueDate : dueDate,
      progress,
      notes: notes.trim(),
      // Etapa sem responsável fica com os da ação (gravado, não só herdado).
      steps: fillStepResponsibles(steps, responsibles),
    };

    // A gravação é otimista: a tela muda na hora e o aviso de sucesso só vem
    // quando o servidor confirma. Na recusa, o store volta ao estado salvo e o
    // formulário guarda um rascunho para não perder o que foi digitado.
    const sourceAction = action;
    const draftKey = draftKeyOf(action);
    const draftValues = values;
    const reopen = onRequestReopen;
    const view = onViewAction;

    function handleFailure(message?: string) {
      drafts.set(draftKey, { values: draftValues, action: sourceAction });
      const reason = message ?? "Não foi possível salvar os dados.";
      toast({
        type: "error",
        title: sourceAction ? "Alteração não salva" : "Ação não cadastrada",
        description: reopen
          ? reason
          : `${reason} O rascunho volta na próxima vez que abrir o formulário.`,
        action: reopen
          ? { label: "Reabrir", onClick: () => reopen(sourceAction) }
          : undefined,
      });
      // `true`: o store não mostra o próprio aviso de erro.
      return true;
    }

    function handleSuccess(id: string, title: string) {
      toast({
        type: "success",
        title,
        action: view ? { label: "Ver ação", onClick: () => view(id) } : undefined,
      });
    }

    if (action) {
      const id = action.id;
      updateAction(id, input, (ok, error) => {
        if (ok) {
          handleSuccess(id, `Ação ${id} atualizada`);
          return;
        }
        return handleFailure(error);
      });
    } else {
      let createdId = "";
      createdId = addAction(input, (ok, error) => {
        if (ok) {
          handleSuccess(createdId, `Ação ${createdId} cadastrada`);
          return;
        }
        return handleFailure(error);
      }).id;
    }

    onOpenChange(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    handleSave();
  }

  function handleKeyDownCapture(event: KeyboardEvent<HTMLFormElement>) {
    // Ctrl/Cmd+Enter salva de qualquer campo (antes do Enter das etapas criar etapa).
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.stopPropagation();
      handleSave();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    // Enter sozinho num campo de uma linha não envia o formulário (evita salvar
    // sem querer); textarea quebra linha e as etapas tratam o próprio Enter.
    if (
      event.key === "Enter" &&
      !event.ctrlKey &&
      !event.metaKey &&
      event.target instanceof HTMLInputElement
    ) {
      event.preventDefault();
    }
  }

  function handleRemoveAction() {
    if (!action) return;
    const removedId = action.id;
    const pending = scheduleRemoveActions([removedId]);
    setConfirmOpen(false);
    onOpenChange(false);
    toast({
      title: "Ação excluída",
      description: removedId,
      type: "success",
      timeout: UNDO_DELETE_MS,
      action: {
        label: "Desfazer",
        onClick: () => {
          if (!pending.undo()) {
            toast({
              title: "Não foi possível desfazer",
              description: "A exclusão já foi gravada.",
              type: "error",
            });
          }
        },
      },
    });
  }

  /** Foco inicial ao criar: primeiro obrigatório vazio. Na edição, o padrão do diálogo. */
  function initialFocus(openType: string): boolean | HTMLElement | null {
    if (action || readOnly) return true;
    const start =
      drafts.get("new")?.values ??
      initialValues({ action, areas, processes, defaultAreaId, defaultProcessId });
    const target = REQUIRED_FOCUS_ORDER.find(([key]) => {
      const value = start[key];
      return typeof value === "string" && !value.trim();
    });
    if (!target) return true;
    const element = contentRef.current?.querySelector<HTMLElement>(`#${target[1]}`);
    // No toque, não abre o teclado virtual sozinho num campo de texto.
    if (
      openType === "touch" &&
      (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
    ) {
      return true;
    }
    return element ?? true;
  }

  const fieldErrorCount = Object.keys(errors).filter((key) => key !== "startDate").length;
  const stepErrorCount = Object.keys(stepErrors).length;
  const totalErrors = fieldErrorCount + stepErrorCount;
  const onlyMissing =
    stepErrorCount === 0 &&
    Object.entries(errors).every(
      ([key, message]) => key === "startDate" || message !== DATE_ORDER_ERROR,
    );
  const errorSummary =
    attempted && totalErrors > 0
      ? onlyMissing
        ? `Preencha ${totalErrors} ${pluralize(totalErrors, "campo obrigatório", "campos obrigatórios")}.`
        : `Corrija ${totalErrors} ${pluralize(totalErrors, "campo", "campos")} para salvar.`
      : "";

  const collapsed = !showDetails && !action;
  const processName = currentProcess?.name ?? "Processo removido";

  const statusHint = allStepsDone
    ? "Todas as etapas foram concluídas. Para mudar o status, reabra uma etapa."
    : conclusionBlocked
      ? "Conclua todas as etapas para concluir a ação."
      : null;

  const progressBlock = (
    <div className="grid gap-1.5">
      <Label id="action-progress-label" htmlFor="action-progress">
        % concluído
      </Label>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={progress}
          aria-labelledby="action-progress-label"
          aria-valuetext={`${progress}%`}
          onChange={(event) => {
            setProgressText(null);
            handleProgressChange(Number(event.target.value));
          }}
          className="h-2 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-60 max-sm:h-11"
        />
        <div className="relative w-20 shrink-0">
          <Input
            id="action-progress"
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={1}
            value={progressText ?? String(progress)}
            onChange={(event) => {
              const raw = event.target.value;
              setProgressText(raw);
              if (raw.trim() !== "") handleProgressChange(Number(raw));
            }}
            onBlur={() => setProgressText(null)}
            className="pr-6 text-right tabular-nums max-sm:h-11"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-muted-foreground"
          >
            %
          </span>
        </div>
      </div>
    </div>
  );

  const statusBlock = (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="action-status">Status</Label>
        {overdueLabel ? <OverdueChip label={overdueLabel} /> : null}
      </div>
      <Select
        items={MANUAL_ACTION_STATUSES.map((item) => ({
          value: item,
          label: ACTION_STATUS_META[item].label,
        }))}
        value={status}
        disabled={allStepsDone}
        onValueChange={(nextValue) =>
          handleStatusChange((nextValue ?? "pendente") as ActionStatus)
        }
      >
        <SelectTrigger
          id="action-status"
          className="w-full"
          aria-describedby={describedBy(
            statusHint && "action-status-hint",
            overdueLabel && "action-overdue-hint",
          )}
        >
          <SelectValue>
            {(value: ActionStatus | null) =>
              value ? (
                <>
                  <Dot color={ACTION_STATUS_META[value].color} />
                  {ACTION_STATUS_META[value].label}
                </>
              ) : (
                "Selecione…"
              )
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {MANUAL_ACTION_STATUSES.map((item) => (
            <SelectItem
              key={item}
              value={item}
              disabled={item === "concluida" && conclusionBlocked}
            >
              <Dot color={ACTION_STATUS_META[item].color} />
              {ACTION_STATUS_META[item].label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {statusHint ? (
        <p id="action-status-hint" className="text-xs text-muted-foreground">
          {statusHint}
        </p>
      ) : null}
      {overdueLabel ? (
        <p id="action-overdue-hint" className="text-xs text-muted-foreground">
          O atraso vem do prazo; não é um status escolhido.
        </p>
      ) : null}
    </div>
  );

  const editForm = (
    <>
      <FormSection id="action-section-where" title="Onde">
        <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="action-area">
              Área <RequiredMark />
            </Label>
            <Select
              items={areas.map((area) => ({ value: area.id, label: area.name }))}
              value={areaId || null}
              onValueChange={(nextValue) => handleAreaChange(nextValue ?? "")}
            >
              <SelectTrigger
                id="action-area"
                aria-required="true"
                aria-invalid={Boolean(errors.areaId)}
                aria-describedby={describedBy(errors.areaId && errorId("action-area"))}
                className="w-full"
              >
                <SelectValue placeholder="Selecione…" />
              </SelectTrigger>
              <SelectContent>
                {areas.map((area) => (
                  <SelectItem key={area.id} value={area.id}>
                    {area.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldError id="action-area">{errors.areaId}</FieldError>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="action-process">
              Processo <RequiredMark />
            </Label>
            <Select
              items={areaProcesses.map((process) => ({
                value: process.id,
                label: process.name,
              }))}
              value={processId || null}
              onValueChange={(nextValue) => update({ processId: nextValue ?? "" })}
            >
              <SelectTrigger
                id="action-process"
                aria-required="true"
                aria-invalid={Boolean(errors.processId)}
                aria-describedby={describedBy(
                  errors.processId && errorId("action-process"),
                )}
                className="w-full"
              >
                <SelectValue>
                  {(value: string | null) => {
                    const process = value
                      ? processes.find((item) => item.id === value)
                      : undefined;
                    if (!process) return areaId ? "Selecione…" : "Selecione a área primeiro";
                    return (
                      <>
                        <Dot color={statusInfo(process.status, statuses).hex} />
                        <span className="truncate">{process.name}</span>
                      </>
                    );
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {areaProcesses.map((process) => {
                  const info = statusInfo(process.status, statuses);
                  return (
                    <SelectItem key={process.id} value={process.id}>
                      <Dot color={info.hex} />
                      {process.name}
                      <span className="sr-only">({info.label})</span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            <FieldError id="action-process">{errors.processId}</FieldError>
          </div>
        </div>
      </FormSection>

      <FormSection id="action-section-what" title="O quê" className="gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="action-problem">
            Problema / oportunidade <RequiredMark />
          </Label>
          <Textarea
            id="action-problem"
            value={problem}
            onChange={(event) => update({ problem: event.target.value })}
            onBlur={() => revalidate(["problem"])}
            placeholder="Descreva o gargalo, risco ou oportunidade no processo…"
            className="min-h-24"
            aria-required="true"
            aria-invalid={Boolean(errors.problem)}
            aria-describedby={describedBy(errors.problem && errorId("action-problem"))}
          />
          <FieldError id="action-problem">{errors.problem}</FieldError>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="action-plan">
            Ação proposta <RequiredMark />
          </Label>
          <Textarea
            id="action-plan"
            value={actionText}
            onChange={(event) => update({ actionText: event.target.value })}
            onBlur={() => revalidate(["actionText"])}
            placeholder="Detalhe a ação prática a ser executada…"
            className="min-h-28"
            aria-required="true"
            aria-invalid={Boolean(errors.actionText)}
            aria-describedby={describedBy(errors.actionText && errorId("action-plan"))}
          />
          <FieldError id="action-plan">{errors.actionText}</FieldError>
        </div>
      </FormSection>

      <FormSection id="action-section-who" title="Quem e quando">
        <div className="grid grid-cols-2 gap-4 *:min-w-0">
          <div className="col-span-2 grid gap-1.5 sm:col-span-1">
            <Label htmlFor="action-responsible">
              Responsáveis <RequiredMark />
            </Label>
            <ResponsiblesField
              id="action-responsible"
              value={responsibles}
              onChange={(next) => update({ responsibles: next })}
              onBlur={() => revalidate(["responsibles"])}
              suggestions={responsibleOptions}
              placeholder="Nome do responsável"
              invalid={Boolean(errors.responsibles)}
              describedBy={describedBy(
                errors.responsibles && errorId("action-responsible"),
              )}
            />
            <FieldError id="action-responsible">{errors.responsibles}</FieldError>
          </div>

          <div className="col-span-2 grid gap-1.5 sm:col-span-1">
            <Label htmlFor="action-priority">Prioridade</Label>
            <Select
              items={ACTION_PRIORITIES.map((item) => ({
                value: item,
                label: PRIORITY_META[item].label,
              }))}
              value={priority}
              onValueChange={(nextValue) =>
                update({ priority: (nextValue ?? DEFAULT_PRIORITY) as ActionPriority })
              }
            >
              <SelectTrigger id="action-priority" className="w-full">
                <SelectValue>
                  {(value: ActionPriority | null) => {
                    const meta = PRIORITY_META[value ?? DEFAULT_PRIORITY];
                    return (
                      <>
                        <Dot color={meta.color} />
                        {meta.label}
                      </>
                    );
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ACTION_PRIORITIES.map((item) => (
                  <SelectItem key={item} value={item}>
                    <Dot color={PRIORITY_META[item].color} />
                    {PRIORITY_META[item].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className={cn("grid gap-1.5", collapsed && "max-sm:hidden")}>
            <Label htmlFor="action-start">Início</Label>
            <DatePicker
              id="action-start"
              value={startDate}
              onValueChange={(nextValue) => update({ startDate: nextValue })}
              onBlur={() => revalidate(["startDate", "dueDate"])}
              aria-invalid={Boolean(errors.startDate)}
              aria-describedby={describedBy(errors.startDate && errorId("action-due"))}
            />
          </div>

          <div className={cn("grid gap-1.5", collapsed && "max-sm:col-span-2")}>
            <Label htmlFor="action-due">
              Prazo {dueDateLocked ? null : <RequiredMark />}
            </Label>
            <DatePicker
              id="action-due"
              value={dueDate}
              onValueChange={(nextValue) => update({ dueDate: nextValue })}
              onBlur={() => revalidate(["startDate", "dueDate"])}
              min={startDate || undefined}
              disabled={dueDateLocked}
              aria-required={dueDateLocked ? undefined : "true"}
              aria-invalid={Boolean(errors.dueDate)}
              aria-describedby={describedBy(
                dueDateLocked && "action-due-locked",
                errors.dueDate && errorId("action-due"),
              )}
            />
            {dueDateLocked ? (
              <p id="action-due-locked" className="text-xs text-muted-foreground">
                Seu perfil não altera o prazo de ações já cadastradas.
              </p>
            ) : null}
            <FieldError id="action-due">{errors.dueDate}</FieldError>
          </div>
        </div>
      </FormSection>

      {collapsed ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => setShowDetails(true)}
          className="gap-1.5 max-sm:h-11 sm:hidden"
        >
          <ChevronDown className="size-4" />
          Mais detalhes: início, status, etapas, observações
        </Button>
      ) : null}

      <FormSection
        id="action-section-execution"
        title="Execução"
        className={cn(collapsed && "max-sm:hidden")}
      >
        {/* Com etapas, o progresso vem delas e aparece só na barra das
            etapas: nada de slider ou campo para arrastar e digitar. */}
        {hasSteps ? (
          <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">{statusBlock}</div>
        ) : (
          <div className="grid gap-4 *:min-w-0 sm:grid-cols-2">
            {statusBlock}
            {progressBlock}
          </div>
        )}
        <ActionStepsField
          steps={steps}
          onChange={handleStepsChange}
          savedIds={new Set(action?.steps.map((step) => step.id))}
          canChangeSaved={permissions.action.updateDueDate}
          readOnly={false}
          minDate={startDate}
          maxDate={dueDate}
          actionResponsibles={responsibles}
          responsibleSuggestions={responsibleOptions}
          errors={stepErrors}
        />
      </FormSection>

      <div className={cn("grid gap-1.5", collapsed && "max-sm:hidden")}>
        <Label htmlFor="action-notes">Observações / evidências</Label>
        <Textarea
          id="action-notes"
          value={notes}
          onChange={(event) => update({ notes: event.target.value })}
          placeholder="Registre evidências, links de POP, indicadores alcançados ou bloqueios…"
          className="min-h-20"
        />
      </div>

      {action ? (
        <ActionHistory
          actionId={action.id}
          canRestore={canSave}
          onRestored={() => onOpenChange(false)}
        />
      ) : null}
    </>
  );

  const readView = (
    <>
      <FormSection id="action-section-where" title="Onde">
        <dl className="grid gap-4 *:min-w-0 sm:grid-cols-2">
          <ReadField label="Área">{currentArea?.name ?? <Empty />}</ReadField>
          <ReadField label="Processo">
            {currentProcess ? (
              <span className="inline-flex items-center gap-1.5">
                <Dot color={statusInfo(currentProcess.status, statuses).hex} />
                {currentProcess.name}
                <span className="sr-only">
                  ({statusInfo(currentProcess.status, statuses).label})
                </span>
              </span>
            ) : (
              <Empty />
            )}
          </ReadField>
        </dl>
      </FormSection>

      <FormSection id="action-section-what" title="O quê">
        <dl className="grid gap-4">
          <ReadField label="Problema / oportunidade">{problem || <Empty />}</ReadField>
          <ReadField label="Ação proposta">{actionText || <Empty />}</ReadField>
        </dl>
      </FormSection>

      <FormSection id="action-section-who" title="Quem e quando">
        <dl className="grid grid-cols-2 gap-4 *:min-w-0 sm:grid-cols-4">
          <ReadField label={responsibles.length > 1 ? "Responsáveis" : "Responsável"}>{formatResponsibles(responsibles) || <Empty />}</ReadField>
          <ReadField label="Prioridade">
            <Chip className={PRIORITY_META[priority].className}>
              {PRIORITY_META[priority].label}
            </Chip>
          </ReadField>
          <ReadField label="Início">
            {startDate ? <span className="tabular-nums">{formatDate(startDate)}</span> : <Empty />}
          </ReadField>
          <ReadField label="Prazo">
            {dueDate ? <span className="tabular-nums">{formatDate(dueDate)}</span> : <Empty />}
          </ReadField>
        </dl>
      </FormSection>

      <FormSection id="action-section-execution" title="Execução">
        <dl className="grid grid-cols-2 gap-4 *:min-w-0">
          <ReadField label="Status">
            <span className="flex flex-wrap items-center gap-1.5">
              <Chip className={ACTION_STATUS_META[status].className}>
                {ACTION_STATUS_META[status].label}
              </Chip>
              {overdueLabel ? <OverdueChip label={overdueLabel} /> : null}
            </span>
          </ReadField>
          {hasSteps ? null : (
            <ReadField label="% concluído">
              <span className="tabular-nums">{progress}%</span>
            </ReadField>
          )}
        </dl>
        <ActionStepsField
          steps={steps}
          onChange={handleStepsChange}
          savedIds={new Set(action?.steps.map((step) => step.id))}
          canChangeSaved={false}
          readOnly
          minDate={startDate}
          maxDate={dueDate}
          actionResponsibles={responsibles}
          responsibleSuggestions={responsibleOptions}
          errors={stepErrors}
        />
      </FormSection>

      <dl>
        <ReadField label="Observações / evidências">{notes || <Empty />}</ReadField>
      </dl>

      {action ? (
        <ActionHistory
          actionId={action.id}
          canRestore={false}
          onRestored={() => onOpenChange(false)}
        />
      ) : null}
    </>
  );

  const shortcutLabel = isApple ? "⌘" : "Ctrl";

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) onOpenChange(true);
        else requestClose();
      }}
    >
      <DialogContent
        ref={contentRef}
        initialFocus={initialFocus}
        // O <form> é `display: contents`: as seções viram itens desta grade.
        // Coluna `minmax(0,1fr)` para nenhum texto longo (ex.: o subtítulo
        // truncado) alargar o diálogo além da tela.
        className="grid-cols-[minmax(0,1fr)] sm:max-w-3xl [&>*]:min-w-0"
      >
        <form
          noValidate
          onSubmit={handleSubmit}
          onKeyDownCapture={handleKeyDownCapture}
          onKeyDown={handleKeyDown}
          className="contents"
        >
          <DialogHeader>
            <DialogTitle className="pr-8">
              {!action
                ? "Nova ação"
                : canSave
                  ? `Editar ação ${action.id}`
                  : `Ação ${action.id}`}
            </DialogTitle>
            <DialogDescription className={cn(!action && "max-sm:sr-only")}>
              {action ? (
                <span className="block truncate">
                  {processName} · {excerpt(action.action) || "Sem descrição"}
                </span>
              ) : readOnly ? (
                "Seu perfil permite consultar, mas não cadastrar, ações."
              ) : (
                "Registre o problema, a ação e quem responde por ela até quando."
              )}
            </DialogDescription>
            {action && readOnly ? (
              <p className="text-xs text-muted-foreground">
                Somente consulta: seu acesso a este processo não permite alterar a ação.
              </p>
            ) : null}
            {!readOnly ? (
              <p className="text-xs text-muted-foreground">
                <span aria-hidden="true">* </span>obrigatório
              </p>
            ) : null}
            {restoredDraft && !readOnly ? (
              <p
                role="status"
                className="flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1.5 text-xs text-foreground"
              >
                <History aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                Rascunho restaurado da tentativa que não foi salva.
              </p>
            ) : null}
          </DialogHeader>

          {readOnly ? readView : editForm}

          <DialogFooter className="flex-row flex-wrap items-center gap-2 sm:justify-between">
            {action && permissions.action.delete && editableAction ? (
              <Button
                type="button"
                variant="destructive"
                onClick={() => setConfirmOpen(true)}
                aria-label="Excluir ação"
                className="gap-1.5 max-sm:h-11"
              >
                <Trash2 className="size-3.5" />
                <span className="hidden sm:inline">Excluir</span>
              </Button>
            ) : null}

            <p
              role="alert"
              className={
                errorSummary
                  ? "text-xs text-destructive max-sm:order-first max-sm:basis-full sm:mr-auto"
                  : "sr-only"
              }
            >
              {errorSummary}
            </p>

            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={requestClose}
                className="max-sm:h-11"
              >
                {canSave ? "Cancelar" : "Fechar"}
              </Button>
              {canSave ? (
                <Button
                  type="submit"
                  aria-keyshortcuts="Control+Enter Meta+Enter"
                  title={`${action ? "Salvar alterações" : "Cadastrar ação"} (${shortcutLabel}+Enter)`}
                  className="bg-navy text-navy-foreground hover:bg-navy/90 max-sm:h-11"
                >
                  {action ? "Salvar alterações" : "Cadastrar ação"}
                  <KbdGroup aria-hidden="true" className="max-sm:hidden">
                    <Kbd className="bg-navy-foreground/15 text-navy-foreground">
                      {shortcutLabel}
                    </Kbd>
                    <Kbd className="bg-navy-foreground/15 text-navy-foreground">Enter</Kbd>
                  </KbdGroup>
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
      {action ? (
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir ação?</AlertDialogTitle>
              <AlertDialogDescription>
                A ação {action.id}{" "}
                <strong className="line-clamp-2 break-words text-foreground">
                  {action.action}
                </strong>{" "}
                será excluída do Plano de Ação, com as etapas. Você poderá
                desfazer por alguns segundos.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose
                render={<Button type="button" variant="outline" className="max-sm:h-11" />}
              >
                Cancelar
              </AlertDialogClose>
              <Button
                type="button"
                variant="destructive"
                onClick={handleRemoveAction}
                className="max-sm:h-11"
              >
                Excluir
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar alterações?</AlertDialogTitle>
            <AlertDialogDescription>
              O que você preencheu nesta ação ainda não foi salvo e será perdido.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose
              render={<Button type="button" variant="outline" className="max-sm:h-11" />}
            >
              Continuar editando
            </AlertDialogClose>
            <Button
              type="button"
              variant="destructive"
              className="max-sm:h-11"
              onClick={() => {
                setConfirmDiscardOpen(false);
                onOpenChange(false);
              }}
            >
              Descartar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
