"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { startImpersonating } from "@/lib/impersonation";

/**
 * Dialog controlado que entra na conta do usuário (impersonação do Better
 * Auth), com confirmação; aberto pelo menu de ações da linha. O servidor só
 * permite ao admin, nunca sobre outro admin nem conta desativada.
 */
export function ImpersonateUserDialog({
  user,
  open,
  onOpenChange,
  finalFocus,
}: {
  user: { id: string; name: string; email: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Elemento que recebe o foco ao fechar (o gatilho do menu). */
  finalFocus?: React.RefObject<HTMLElement | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);

  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) setError(null);
  }

  async function handleConfirm() {
    setError(null);
    setIsStarting(true);
    try {
      const result = await startImpersonating(user.id);
      // Com sucesso a página recarrega; mantém o botão em "Entrando...".
      if (result.error) {
        setError(result.error);
        setIsStarting(false);
      }
    } catch {
      setError("Não foi possível conectar ao servidor. Tente novamente.");
      setIsStarting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>Entrar como {user.name}?</DialogTitle>
          <DialogDescription>
            Você verá e agirá no sistema exatamente como {user.email}, por até 1 hora.
            Para voltar à sua conta, use o botão flutuante que aparece na tela.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isStarting}
          >
            Cancelar
          </Button>
          <Button type="button" onClick={() => void handleConfirm()} disabled={isStarting}>
            {isStarting ? "Entrando..." : "Entrar como"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
