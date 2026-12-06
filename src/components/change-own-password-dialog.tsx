"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import { authClient } from "@/lib/auth-client";
import { changeOwnPasswordSchema, fieldErrors } from "@/lib/validation/auth";

type Field = "currentPassword" | "newPassword" | "confirmPassword";

const FIELDS: { name: Field; label: string; autoComplete: string }[] = [
  { name: "currentPassword", label: "Senha atual", autoComplete: "current-password" },
  { name: "newPassword", label: "Nova senha", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Confirmar nova senha", autoComplete: "new-password" },
];

const EMPTY: Record<Field, string> = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
};

/**
 * Troca da própria senha (menu da conta). Usa o `/change-password` do Better
 * Auth, que exige sessão e confere a senha atual no servidor.
 */
export function ChangeOwnPasswordDialog({
  open,
  onOpenChange,
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const { toast } = useToast();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (isSaving && !nextOpen) return;
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setValues(EMPTY);
      setErrors({});
      setFormError(null);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setErrors({});

    const parsed = changeOwnPasswordSchema.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }

    setIsSaving(true);
    try {
      const result = await authClient.changePassword({
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
      });
      if (result.error) {
        // Senha atual errada volta como INVALID_PASSWORD.
        if (result.error.code === "INVALID_PASSWORD") {
          setErrors({ currentPassword: "Senha atual incorreta." });
        } else if (result.error.status === 429) {
          setFormError("Muitas tentativas. Aguarde um minuto e tente novamente.");
        } else if (result.error.status === 401) {
          setFormError("Sua sessão expirou. Entre novamente para trocar a senha.");
        } else if (result.error.status === 403) {
          // Mensagens 403 vêm do nosso hook, já em português.
          setFormError(result.error.message ?? "Você não pode trocar a senha agora.");
        } else {
          setFormError("Não foi possível alterar a senha. Tente novamente.");
        }
        return;
      }
      setIsSaving(false);
      handleOpenChange(false);
      toast({ title: "Senha alterada", type: "success" });
    } catch {
      setFormError("Não foi possível conectar ao servidor. Tente novamente.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Alterar minha senha</DialogTitle>
          <DialogDescription>
            Confirme a senha atual e escolha uma nova. Você continua conectado.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {FIELDS.map((field, index) => {
            const inputId = `${id}-${field.name}`;
            const error = errors[field.name];
            return (
              <div key={field.name} className="flex flex-col gap-2">
                <Label htmlFor={inputId}>{field.label}</Label>
                <Input
                  id={inputId}
                  type="password"
                  autoComplete={field.autoComplete}
                  autoFocus={index === 0}
                  value={values[field.name]}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [field.name]: event.target.value,
                    }))
                  }
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? `${inputId}-error` : undefined}
                />
                {error ? (
                  <p id={`${inputId}-error`} className="text-sm text-destructive">
                    {error}
                  </p>
                ) : field.name === "newPassword" ? (
                  <p className="text-xs text-muted-foreground">
                    Pelo menos 8 caracteres.
                  </p>
                ) : null}
              </div>
            );
          })}

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isSaving}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving ? "Salvando..." : "Salvar nova senha"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
