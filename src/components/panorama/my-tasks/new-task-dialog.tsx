"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import {
  MAX_TASK_NOTES_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  personalTaskCreateSchema,
  type PersonalTask,
  type PersonalTaskUpdate,
} from "@/lib/panorama/personal-tasks";
import { cn } from "@/lib/utils";
import type { usePersonalTasks } from "./use-personal-tasks";

function addDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Cadastro (ou edição, com `task`) de tarefa das reuniões do dia a dia: o que
 * fazer, até quando e observações. "Salvar e criar outra" mantém o modal aberto
 * para anotar em sequência.
 */
export function NewTaskDialog({
  open,
  onOpenChange,
  api,
  defaultDate,
  today,
  task,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  api: ReturnType<typeof usePersonalTasks>;
  defaultDate: string;
  today: string;
  /** Tarefa a editar; sem ela, o modal cria uma nova. */
  task?: PersonalTask | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Remonta a cada abertura: começa limpo (ou com a tarefa) e com a data padrão. */}
        {open ? (
          <TaskFields
            key={task?.id ?? "new"}
            api={api}
            defaultDate={defaultDate}
            today={today}
            task={task ?? null}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TaskFields({
  api,
  defaultDate,
  today,
  task,
  onDone,
}: {
  api: ReturnType<typeof usePersonalTasks>;
  defaultDate: string;
  today: string;
  task: PersonalTask | null;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const titleId = useId();
  const dateId = useId();
  const notesId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const keepOpen = useRef(false);
  const [title, setTitle] = useState(task?.title ?? "");
  const [dueDate, setDueDate] = useState(task?.dueDate ?? defaultDate);
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const editing = task !== null;

  const quick = [
    { label: "Hoje", value: today },
    { label: "Amanhã", value: addDays(today, 1) },
    { label: "Em 7 dias", value: addDays(today, 7) },
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const again = keepOpen.current && !editing;
    keepOpen.current = false;
    const parsed = personalTaskCreateSchema.safeParse({ title, dueDate, notes });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Confira a tarefa e a data.");
      inputRef.current?.focus();
      return;
    }
    setError(null);

    if (editing) {
      // Envia só o que mudou.
      const patch: PersonalTaskUpdate = {};
      if (parsed.data.title !== task.title) patch.title = parsed.data.title;
      if (parsed.data.dueDate !== task.dueDate) patch.dueDate = parsed.data.dueDate;
      if (parsed.data.notes !== task.notes) patch.notes = parsed.data.notes;
      onDone();
      if (Object.keys(patch).length === 0) return;
      const result = await api.update(task.id, patch);
      if (!result.ok) toast({ type: "error", title: "Tarefa não salva", description: result.error });
      return;
    }

    if (again) {
      setTitle("");
      setNotes("");
      setSavedCount((count) => count + 1);
      inputRef.current?.focus();
    } else {
      onDone();
    }
    // Otimista: a tarefa aparece na lista na hora; se o servidor recusar, avisa.
    const result = await api.create(parsed.data);
    if (!result.ok) {
      toast({ type: "error", title: "Tarefa não criada", description: `${parsed.data.title}: ${result.error}` });
    }
  };

  // Ctrl/⌘+Enter salva de dentro das observações (Enter sozinho quebra a linha).
  const onNotesKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <form onSubmit={submit} noValidate className="grid min-w-0 gap-4">
      <DialogHeader>
        <DialogTitle className="text-base font-bold">{editing ? "Editar tarefa" : "Nova tarefa"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "Ajuste o que precisa ser feito, a data ou as observações."
            : "Anote o que ficou combinado e até quando precisa ser feito. Depois é só marcar o check."}
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-1.5">
        <label htmlFor={titleId} className="text-sm font-medium">
          O que precisa ser feito
        </label>
        <Input
          ref={inputRef}
          id={titleId}
          autoFocus
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
            if (error) setError(null);
          }}
          maxLength={MAX_TASK_TITLE_LENGTH}
          placeholder="Ex.: enviar a ata da reunião para o time"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        {error ? (
          <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <div className="grid gap-1.5">
        <label htmlFor={dateId} className="text-sm font-medium">
          Fazer até
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <DatePicker id={dateId} value={dueDate} onValueChange={setDueDate} className="w-44" />
          <div role="group" aria-label="Datas rápidas" className="flex flex-wrap gap-1">
            {quick.map((option) => (
              <button
                key={option.label}
                type="button"
                aria-pressed={dueDate === option.value}
                onClick={() => setDueDate(option.value)}
                className={cn(
                  "h-7 rounded-full border px-2.5 text-xs font-medium outline-none select-none",
                  "transition-colors duration-150 ease-(--ease-out) focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:h-10",
                  dueDate === option.value
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={notesId} className="text-sm font-medium">
            Observações <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          {notes.length > MAX_TASK_NOTES_LENGTH * 0.8 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {notes.length}/{MAX_TASK_NOTES_LENGTH}
            </span>
          ) : null}
        </div>
        <Textarea
          id={notesId}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onKeyDown={onNotesKey}
          maxLength={MAX_TASK_NOTES_LENGTH}
          rows={3}
          placeholder="Detalhes, quem pediu, em qual reunião…"
          className="min-h-20 resize-y"
        />
      </div>

      <DialogFooter className="flex-row items-center justify-end gap-2">
        {savedCount > 0 ? (
          <p aria-live="polite" className="mr-auto text-xs text-muted-foreground tabular-nums">
            {savedCount} {savedCount === 1 ? "tarefa adicionada" : "tarefas adicionadas"}
          </p>
        ) : null}
        {editing ? null : (
          // type="button": o Enter (envio implícito) usa o botão "Adicionar", que fecha.
          <Button
            type="button"
            variant="outline"
            onClick={(event) => {
              keepOpen.current = true;
              event.currentTarget.form?.requestSubmit();
            }}
          >
            Salvar e criar outra
          </Button>
        )}
        <Button type="submit">{editing ? "Salvar" : "Adicionar"}</Button>
      </DialogFooter>
    </form>
  );
}
