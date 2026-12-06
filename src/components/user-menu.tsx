"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, KeyRound, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { ChangeOwnPasswordDialog } from "@/components/change-own-password-dialog";
import { cn } from "cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth-client";
import { clearAuthToken } from "@/lib/api";
import { ROLE_LABELS, canRegisterUsers, toAppRole } from "@/lib/permissions";

export type HeaderUser = {
  name: string;
  email: string;
  role?: string | null;
};

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase() || "?";
}

export function UserMenu({
  user,
  variant = "light",
}: {
  user: HeaderUser;
  variant?: "light" | "navy";
}) {
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Durante a impersonação o servidor recusa a troca: o item nem aparece.
  const { data: sessionData } = authClient.useSession();
  const impersonating = Boolean(sessionData?.session.impersonatedBy);
  const isAdmin = user.role === "admin";
  const isNavy = variant === "navy";
  // Tela de usuários do manager (o admin usa o painel /admin). A rota e as APIs
  // revalidam o perfil no servidor; aqui é só o atalho.
  const canRegister = !isAdmin && canRegisterUsers(user.role);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setIsSigningOut(false);
        return;
      }
      clearAuthToken();
      // Navegação completa (não client-side): com `cacheComponents`, o Next
      // guarda as telas visitadas em <Activity> com o estado intacto. Sem
      // recarregar, ao entrar de novo o menu voltaria com "Saindo..." e o cache
      // do React Query (dados do usuário anterior) continuaria na memória.
      window.location.replace("/sign-in");
    } catch {
      // Mantém o menu disponível para uma nova tentativa.
      setIsSigningOut(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={triggerRef}
          aria-label={`Abrir menu da conta de ${user.name}`}
          className={cn(
            "group flex h-9 items-center gap-2 rounded-full py-0.5 pr-2 pl-0.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 sm:pr-3",
            isNavy
              ? "text-navy-foreground hover:bg-white/10 aria-expanded:bg-white/10 focus-visible:ring-white/40"
              : "hover:bg-muted aria-expanded:bg-muted focus-visible:ring-ring/50",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
              isNavy
                ? "bg-white/10 text-navy-foreground ring-1 ring-white/15"
                : "bg-primary/10 text-primary",
            )}
          >
            {initials(user.name)}
          </span>
          <span className="hidden max-w-36 truncate lg:block">{user.name}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 shrink-0 transition-transform group-aria-expanded:rotate-180",
              isNavy ? "text-navy-foreground/70" : "text-muted-foreground",
            )}
          />
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" sideOffset={18} className="w-64">
          <div className="flex items-start gap-3 px-2 py-2">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
            >
              {initials(user.name)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">
                {user.email}
              </p>
              {isAdmin ? (
                <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                  <ShieldCheck className="size-2.5" />
                  Administrador
                </span>
              ) : (
                <span className="mt-1.5 inline-flex items-center rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                  {ROLE_LABELS[toAppRole(user.role)]}
                </span>
              )}
            </div>
          </div>

          <DropdownMenuSeparator />

          {canRegister ? (
            <>
              <DropdownMenuItem render={<Link href="/user/novo-usuario" />}>
                <UserPlus />
                Usuários
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          ) : null}

          {impersonating ? null : (
            <DropdownMenuItem
              // Abre depois que o menu fecha, para ele não devolver o foco ao
              // gatilho e "brigar" com o diálogo.
              onClick={() => requestAnimationFrame(() => setPasswordOpen(true))}
            >
              <KeyRound />
              Alterar senha
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onClick={handleSignOut}
            disabled={isSigningOut}
          >
            <LogOut />
            {isSigningOut ? "Saindo..." : "Sair"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangeOwnPasswordDialog
        open={passwordOpen}
        onOpenChange={setPasswordOpen}
        finalFocus={triggerRef}
      />
    </>
  );
}
