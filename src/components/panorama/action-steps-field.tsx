"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarClock,
  Circle,
  CircleCheck,
  ListChecks,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  Trash2,
  TriangleAlert,
  Undo2,
  UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import { Textarea } from "@/components/ui/textarea";
import {
  daysUntil,
  deadlineLabel,
  formatDate,
  todayISO,
} from "@/lib/panorama/format";
import { DUE_SOON_DAYS } from "@/lib/panorama/steps";
import { formatResponsibles } from "@/lib/panorama/responsibles";
import {
  ResponsiblesField,
  type ResponsibleSuggestion,
} from "@/components/panorama/responsibles-field";
import { uid } from "@/lib/panorama/store";
import type { ActionStep } from "@/lib/panorama/types";
import { cn } from "@/lib/utils";

/** Tempo para desfazer a remoção de uma etapa. */
const UNDO_MS = 6000;

/**
 * Ações secundárias da linha (remover, adicionar observação): no desktop
 * aparecem ao passar o mouse ou focar a etapa; no toque ficam sempre visíveis.
 * Com opacidade 0 continuam na ordem de Tab, e o foco as revela.
 */
const SECONDARY =
  "transition-opacity duration-150 ease-out pointer-fine:opacity-0 pointer-fine:group-hover/step:opacity-100 pointer-fine:group-focus-within/step:opacity-100";

/**
 * Campo que cresce com o texto. O CSS `field-sizing: content` já faz isso no
 * Chrome/Edge/Safari; no Firefox (sem suporte) ajusta a altura aqui.
 */
function autosize(element: HTMLTextAreaElement | null) {
  if (!element || CSS.supports("field-sizing", "content")) return;
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight + 2}px`;
}

/** Etapa nova já nasce com o prazo da ação, quando a ação tem um. */
function newStep(dueDate: string): ActionStep {
  return {
    id: uid("step"),
    title: "",
    responsibles: [],
    dueDate,
    done: false,
    notes: "",
  };
}

/** Situação do prazo da etapa em aberto: atrasada, perto de vencer ou nada. */
function deadlineTone(step: ActionStep, today: string) {
  if (step.done || !step.dueDate) return null;
  const days = daysUntil(step.dueDate, today);
  if (days < 0) return { tone: "late" as const, label: deadlineLabel(days) };
  if (days <= DUE_SOON_DAYS)
    return { tone: "soon" as const, label: deadlineLabel(days) };
  return null;
}

function DeadlineBadge({
  deadline,
}: {
  deadline: NonNullable<ReturnType<typeof deadlineTone>>;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ring-1 ring-inset",
        deadline.tone === "late"
          ? "bg-critical/10 text-critical ring-critical/25"
          : "bg-warning/15 text-foreground ring-warning/40 dark:text-warning",
      )}
    >
      <CalendarClock aria-hidden="true" className="size-3" />
      {deadline.label}
    </span>
  );
}

/** Etapa em modo leitura: valores estáticos, legíveis e fora dos controles. */
function StaticStep({
  step,
  actionResponsibles,
  today,
}: {
  step: ActionStep;
  actionResponsibles: readonly string[];
  today: string;
}) {
  const deadline = deadlineTone(step, today);
  const responsible = formatResponsibles(step.responsibles);
  const fallback = formatResponsibles(actionResponsibles);

  return (
    <li className="grid gap-1.5 bg-card px-3 py-3">
      <div className="flex items-start gap-2">
        {step.done ? (
          <CircleCheck
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success"
          />
        ) : (
          <Circle
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
          />
        )}
        <p className="min-w-0 flex-1 text-sm leading-snug font-medium [overflow-wrap:anywhere]">
          {step.title.trim() || (
            <span className="text-muted-foreground">Etapa sem nome</span>
          )}
        </p>
      </div>
      <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-6 text-xs">
        <div className="flex items-center gap-1">
          <dt className="sr-only">Situação</dt>
          <dd
            className={cn(
              "font-medium",
              step.done ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {step.done ? "Concluída" : "Em aberto"}
          </dd>
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
            <UserRound aria-hidden="true" className="size-3.5" />
            Responsável
          </dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">
            {responsible ||
              (fallback ? (
                <>
                  {fallback}{" "}
                  <span className="text-muted-foreground">(da ação)</span>
                </>
              ) : (
                <span className="text-muted-foreground">Não informado</span>
              ))}
          </dd>
        </div>
        <div className="flex items-center gap-1">
          <dt className="flex shrink-0 items-center gap-1 text-muted-foreground">
            <CalendarClock aria-hidden="true" className="size-3.5" />
            Prazo
          </dt>
          <dd className="tabular-nums">
            {step.dueDate ? (
              formatDate(step.dueDate)
            ) : (
              <span className="text-muted-foreground">Sem prazo</span>
            )}
          </dd>
        </div>
        {deadline ? <DeadlineBadge deadline={deadline} /> : null}
      </dl>
      {step.notes.trim() ? (
        <div className="grid gap-0.5 pl-6 text-xs">
          <p className="flex items-center gap-1 text-muted-foreground">
            <MessageSquareText aria-hidden="true" className="size-3.5" />
            Observações
          </p>
          <p className="text-sm leading-snug whitespace-pre-wrap break-words">
            {step.notes}
          </p>
        </div>
      ) : null}
    </li>
  );
}

/**
 * Etapas da ação em formato de checklist: uma linha por etapa (concluir, nome,
 * responsável, prazo), com observações sob demanda. Enter no nome cria a
 * próxima etapa, para dividir a ação sem tirar a mão do teclado.
 */
export function ActionStepsField({
  steps,
  onChange,
  savedIds,
  canChangeSaved,
  readOnly,
  minDate,
  maxDate,
  actionResponsibles,
  responsibleSuggestions,
  errors,
}: {
  steps: ActionStep[];
  onChange: (steps: ActionStep[]) => void;
  /** Etapas já salvas: prazo e exclusão dependem de `canChangeSaved`. */
  savedIds: Set<string>;
  canChangeSaved: boolean;
  readOnly: boolean;
  minDate: string;
  /** Prazo da ação ("" = ainda sem prazo, sem limite superior). */
  maxDate: string;
  actionResponsibles: readonly string[];
  /** Sugestões do campo de responsáveis (as mesmas da ação). */
  responsibleSuggestions: readonly ResponsibleSuggestion[];
  /** Mensagem de erro por ID de etapa. */
  errors: Record<string, string>;
}) {
  const today = todayISO();
  /** Etapas com o campo de observações aberto, mesmo que vazio. */
  const [openNotes, setOpenNotes] = useState<Set<string>>(new Set());
  /** Última etapa removida, que ainda pode voltar ao mesmo lugar. */
  const [removed, setRemoved] = useState<{
    step: ActionStep;
    index: number;
  } | null>(null);
  /** O tempo do desfazer para enquanto o mouse ou o foco estão na faixa. */
  const [undoHover, setUndoHover] = useState(false);
  const [undoFocus, setUndoFocus] = useState(false);
  /** Etapa recém-criada que deve receber o foco no nome. */
  const focusIdRef = useRef<string | null>(null);
  /** Remoção feita pelo teclado: o foco vai para o "Desfazer". */
  const focusUndoRef = useRef(false);
  const undoRef = useRef<HTMLButtonElement>(null);
  // Se a etapa voltou por fora (ex.: o formulário foi recarregado), some o desfazer.
  const pending =
    removed && !steps.some((step) => step.id === removed.step.id)
      ? removed
      : null;
  const done = steps.filter((step) => step.done).length;
  const percent = steps.length ? Math.round((done / steps.length) * 100) : 0;
  const hasLocked =
    !canChangeSaved && steps.some((step) => savedIds.has(step.id));
  const canAdd = !readOnly && steps.length < 100;
  const titleId = useId();
  const helpId = useId();

  // Depois de renderizar, leva o foco à etapa nova (nome) ou ao "Desfazer".
  useEffect(() => {
    if (focusUndoRef.current) {
      focusUndoRef.current = false;
      undoRef.current?.focus();
    }
    const id = focusIdRef.current;
    if (!id) return;
    focusIdRef.current = null;
    document
      .querySelector<HTMLTextAreaElement>(`[data-step-title="${id}"]`)
      ?.focus();
  });

  // Desfazer some sozinho depois de UNDO_MS (pausado com mouse ou foco na faixa).
  const undoHeld = undoHover || undoFocus;
  useEffect(() => {
    if (!pending || undoHeld) return;
    const timer = window.setTimeout(() => setRemoved(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [pending, undoHeld]);

  /** Qualquer outra alteração na lista confirma a remoção pendente. */
  function commit(next: ActionStep[]) {
    setRemoved(null);
    onChange(next);
  }

  function update(id: string, patch: Partial<ActionStep>) {
    commit(
      steps.map((step) => (step.id === id ? { ...step, ...patch } : step)),
    );
  }

  function addAfter(index: number) {
    if (!canAdd) return;
    const step = newStep(maxDate);
    commit([...steps.slice(0, index + 1), step, ...steps.slice(index + 1)]);
    focusIdRef.current = step.id;
  }

  function remove(index: number, byKeyboard: boolean) {
    const step = steps[index];
    if (!step) return;
    setUndoHover(false);
    setUndoFocus(false);
    setRemoved({ step, index });
    focusUndoRef.current = byKeyboard;
    onChange(steps.filter((item) => item.id !== step.id));
  }

  function undo() {
    if (!pending) return;
    const at = Math.min(pending.index, steps.length);
    setRemoved(null);
    setUndoHover(false);
    setUndoFocus(false);
    onChange([...steps.slice(0, at), pending.step, ...steps.slice(at)]);
    focusIdRef.current = pending.step.id;
  }

  function showNotes(id: string) {
    setOpenNotes((current) =>
      current.has(id) ? current : new Set(current).add(id),
    );
  }

  function renderUndo(pending: { step: ActionStep; index: number }) {
    const name = pending.step.title.trim();
    return (
      <li
        key={`removed-${pending.step.id}`}
        className="flex animate-in items-center gap-2 bg-muted/60 px-3 py-2 text-sm duration-200 ease-out fade-in-0"
        onMouseEnter={() => setUndoHover(true)}
        onMouseLeave={() => setUndoHover(false)}
        onFocus={() => setUndoFocus(true)}
        onBlur={() => setUndoFocus(false)}
      >
        <Trash2
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground"
        />
        <p role="status" className="min-w-0 flex-1 truncate">
          Etapa removida
          {name ? (
            <span className="text-muted-foreground"> · {name}</span>
          ) : null}
        </p>
        <Button
          ref={undoRef}
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 text-primary hover:bg-primary/10 hover:text-primary"
          onClick={undo}
        >
          <Undo2 data-icon="inline-start" />
          Desfazer
        </Button>
      </li>
    );
  }

  function renderStep(step: ActionStep, index: number) {
    const lockedSaved = savedIds.has(step.id) && !canChangeSaved;
    const label = `etapa ${index + 1}`;
    const error = errors[step.id];
    const errorId = `${step.id}-error`;
    const deadline = deadlineTone(step, today);
    const notesOpen = Boolean(step.notes) || openNotes.has(step.id);

    return (
      <li
        key={step.id}
        className={cn(
          "group/step grid gap-2 bg-card px-3 py-3 transition-colors duration-150 ease-out",
          step.done && "bg-card/60",
          error && "bg-destructive/5",
        )}
      >
        {/* Linha 1: concluir · nome (cresce com o texto) · remover */}
        <div className="flex items-start gap-2">
          <Checkbox
            className="mt-2.5"
            checked={step.done}
            onCheckedChange={(checked) => update(step.id, { done: checked })}
            aria-label={`Concluir ${label}`}
          />
          <Textarea
            data-step-title={step.id}
            rows={1}
            value={step.title}
            maxLength={500}
            ref={autosize}
            onChange={(event) => {
              autosize(event.currentTarget);
              update(step.id, { title: event.target.value });
            }}
            onKeyDown={(event) => {
              // Enter cria a próxima etapa logo abaixo; o texto longo quebra
              // a linha sozinho.
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                addAfter(index);
              }
            }}
            placeholder={`Etapa ${index + 1}: o que será feito`}
            aria-label={`Nome da ${label}`}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? errorId : undefined}
            className={cn(
              "min-h-9 w-auto min-w-0 flex-1 resize-none py-1.5 leading-snug font-medium [overflow-wrap:anywhere]",
              step.done && "text-muted-foreground line-through",
            )}
          />
          {lockedSaved ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className={cn(
                "mt-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive",
                SECONDARY,
              )}
              // detail 0 = acionado pelo teclado: o foco segue para o "Desfazer".
              onClick={(event) => remove(index, event.detail === 0)}
              aria-label={`Remover ${label}`}
              title="Remover etapa"
            >
              <Trash2 />
            </Button>
          )}
        </div>

        {/* Linha 2: responsável · prazo. Rótulo acima do campo: cabe em
            qualquer largura e as duas colunas só aparecem quando há espaço. */}
        <div className="grid min-w-0 gap-x-3 gap-y-2 pl-7 @md/steps:grid-cols-2">
          <div className="grid min-w-0 gap-1">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <UserRound aria-hidden="true" className="size-3.5" />
              Responsáveis
            </span>
            {/* Vazio = recebe os da ação ao salvar (mostrados no placeholder). */}
            <ResponsiblesField
              value={step.responsibles}
              onChange={(next) => update(step.id, { responsibles: next })}
              suggestions={responsibleSuggestions}
              placeholder={formatResponsibles(actionResponsibles) || "Os da ação"}
              ariaLabel={`Responsáveis da ${label} (vazio = recebe os da ação ao salvar)`}
            />
          </div>
          <div className="grid min-w-0 gap-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <CalendarClock aria-hidden="true" className="size-3.5" />
                Prazo
                {lockedSaved ? null : <span aria-hidden="true">*</span>}
              </span>
              {deadline && !error ? <DeadlineBadge deadline={deadline} /> : null}
            </span>
            {lockedSaved ? (
              // Prazo travado pelo perfil: texto legível em vez de campo apagado.
              <span
                className={cn(
                  "flex h-8 items-center text-sm tabular-nums",
                  deadline?.tone === "late" && "font-semibold text-critical",
                )}
              >
                {step.dueDate ? formatDate(step.dueDate) : "Sem prazo"}
              </span>
            ) : (
              <DatePicker
                value={step.dueDate}
                min={minDate || undefined}
                max={maxDate || undefined}
                onValueChange={(dueDate) => update(step.id, { dueDate })}
                aria-label={`Prazo da ${label}`}
                aria-required="true"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? errorId : undefined}
                className={cn(
                  "min-w-0",
                  deadline?.tone === "late" && "font-semibold text-critical",
                )}
              />
            )}
          </div>
        </div>

        {error ? (
          <p
            id={errorId}
            className="flex items-center gap-1 pl-7 text-xs text-destructive"
          >
            <TriangleAlert aria-hidden="true" className="size-3.5" />
            {error}
          </p>
        ) : null}

        {/* Observações: sempre à vista quando há texto; senão, um botão claro. */}
        {notesOpen ? (
          <label className="grid min-w-0 gap-1 pl-7">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <MessageSquareText aria-hidden="true" className="size-3.5" />
              Observações
            </span>
            <Textarea
              value={step.notes}
              maxLength={2000}
              // Recém-aberto pelo botão: já começa a digitar.
              autoFocus={!step.notes}
              ref={autosize}
              onBlur={() => {
                // Vazio ao sair: volta a ser o botão.
                if (!step.notes.trim()) {
                  setOpenNotes((current) => {
                    const next = new Set(current);
                    next.delete(step.id);
                    return next;
                  });
                }
              }}
              onChange={(event) => {
                autosize(event.currentTarget);
                update(step.id, { notes: event.target.value });
              }}
              placeholder="Observações ou evidências desta etapa"
              aria-label={`Observações da ${label}`}
              className="min-h-14 min-w-0 [overflow-wrap:anywhere]"
            />
          </label>
        ) : (
          <div className="pl-7">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                "-ml-2 h-7 text-primary hover:bg-primary/10 hover:text-primary",
                SECONDARY,
              )}
              onClick={() => showNotes(step.id)}
              aria-label={`Adicionar observação à ${label}`}
            >
              <MessageSquarePlus data-icon="inline-start" />
              Adicionar observação
            </Button>
          </div>
        )}
      </li>
    );
  }

  /** Linhas da lista, com a faixa de desfazer no lugar da etapa removida. */
  function renderRows() {
    const rows = steps.map((step, index) =>
      readOnly ? (
        <StaticStep
          key={step.id}
          step={step}
          actionResponsibles={actionResponsibles}
          today={today}
        />
      ) : (
        renderStep(step, index)
      ),
    );
    if (pending && !readOnly) {
      rows.splice(Math.min(pending.index, rows.length), 0, renderUndo(pending));
    }
    return rows;
  }

  const showList = steps.length > 0 || (pending !== null && !readOnly);

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-describedby={!readOnly && showList ? helpId : undefined}
      className="@container/steps grid min-w-0 gap-2.5"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h3
          id={titleId}
          className="flex items-center gap-1.5 text-sm font-medium"
        >
          <ListChecks
            aria-hidden="true"
            className="size-4 text-muted-foreground"
          />
          Etapas
        </h3>
        {steps.length > 0 ? (
          <div
            role="progressbar"
            aria-label="Progresso das etapas"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="ml-auto flex min-w-0 flex-[1_1_10rem] items-center gap-2 sm:max-w-72"
          >
            <span
              aria-hidden="true"
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
            >
              <span
                className={cn(
                  "block h-full rounded-full transition-[width] duration-300 ease-out",
                  done === steps.length ? "bg-success" : "bg-primary",
                )}
                style={{ width: `${percent}%` }}
              />
            </span>
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              <strong className="font-semibold text-foreground">{done}</strong>{" "}
              de {steps.length} concluídas · {percent}%
            </span>
          </div>
        ) : null}
      </div>

      {!readOnly && showList ? (
        <p id={helpId} className="-mt-1 text-xs text-muted-foreground">
          Responsável em branco recebe o da ação ao salvar. Prazo (*) obrigatório
          {maxDate
            ? "; a etapa nova já vem com o prazo da ação."
            : " em toda etapa."}
        </p>
      ) : null}

      {!showList ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-5 text-center">
          <p className="max-w-md text-xs text-muted-foreground">
            {readOnly
              ? "Esta ação não tem etapas."
              : "Divida a ação em etapas, cada uma com responsável e prazo. Com etapas, o % concluído passa a ser calculado automaticamente."}
          </p>
          {canAdd ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => addAfter(-1)}
            >
              <Plus data-icon="inline-start" />
              Adicionar primeira etapa
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-muted/30">
          <ol className="divide-y">{renderRows()}</ol>

          {canAdd ? (
            <button
              type="button"
              onClick={() => addAfter(steps.length - 1)}
              className="flex w-full items-center gap-2 border-t bg-card px-3 py-2 text-left text-sm text-muted-foreground outline-none transition-colors duration-150 ease-out hover:bg-muted/50 hover:text-foreground focus-visible:bg-muted/50 focus-visible:text-foreground"
            >
              <Plus aria-hidden="true" className="size-4" />
              Adicionar etapa
              <span className="ml-auto hidden text-xs sm:inline">
                ou Enter no nome da etapa
              </span>
            </button>
          ) : null}
        </div>
      )}

      {hasLocked && !readOnly ? (
        <p className="text-xs text-muted-foreground">
          Seu perfil não altera o prazo nem exclui etapas já cadastradas.
        </p>
      ) : null}
    </div>
  );
}
