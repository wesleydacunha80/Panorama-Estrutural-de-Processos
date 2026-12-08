"use client";

import { JolivanLogo, PrsWordmark } from "@/components/jolivan-logo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  History,
  Home,
  LayoutDashboard,
  ListChecks,
  ListTodo,
  LogIn,
  Network,
  Shapes,
  Users,
  UsersRound,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { closeOpenModals } from "@/lib/bottom-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { UserMenu, type HeaderUser } from "@/components/user-menu";
import { panoramaPermissions } from "@/lib/permissions";
import { prefetchHeadcount } from "@/lib/panorama/headcount-query";
import { useQueryClient } from "@tanstack/react-query";

const APP_LINKS = [
  {
    key: "panorama",
    href: "/user/panorama",
    label: "Panorama",
    shortLabel: "Panorama",
    icon: Network,
  },
  {
    key: "dashboard",
    href: "/user/dashboard",
    label: "Dashboard",
    shortLabel: "Dashboard",
    icon: LayoutDashboard,
  },
  {
    key: "plano",
    href: "/user/plano-de-acao",
    label: "Plano de Ação",
    shortLabel: "Plano",
    icon: ListChecks,
  },
  {
    key: "areas",
    href: "/user/areas",
    label: "Áreas",
    shortLabel: "Áreas",
    icon: Shapes,
  },
  {
    key: "demograma",
    href: "/user/demograma",
    label: "Pessoas",
    shortLabel: "Pessoas",
    icon: UsersRound,
  },
  {
    key: "minhas",
    href: "/user/minhas-tarefas",
    label: "Minhas tarefas",
    shortLabel: "Tarefas",
    icon: ListTodo,
  },
];

const ADMIN_LINKS = [
  {
    key: "home",
    href: "/user/dashboard",
    label: "Início",
    shortLabel: "Início",
    icon: Home,
  },
  {
    key: "admin",
    href: "/admin",
    label: "Usuários",
    shortLabel: "Usuários",
    icon: Users,
  },
  {
    key: "status",
    href: "/admin/status-operacional",
    label: "Status operacional",
    shortLabel: "Status",
    icon: Activity,
  },
  {
    key: "dimensions",
    href: "/admin/dimensoes",
    label: "Ícones de suporte",
    shortLabel: "Ícones",
    icon: Shapes,
  },
  {
    key: "history",
    href: "/admin/historico",
    label: "Histórico",
    shortLabel: "Histórico",
    icon: History,
  },
];

export function AppHeader({
  user,
  variant = "app",
  current,
}: {
  user: HeaderUser | null;
  variant?: "app" | "admin";
  current?: "home" | "admin" | "status" | "dimensions" | "history";
}) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  // Pessoas: começa a buscar o quadro ao apontar/focar o link, antes do clique.
  // A rota GET só exige sessão (o servidor recorta o que a pessoa vê).
  const prefetchFor = (key: string) =>
    key === "demograma" && user && variant === "app"
      ? () => void prefetchHeadcount(queryClient)
      : undefined;
  // Cadastro de áreas só aparece para perfis que podem gerenciar áreas.
  const canManageAreas = panoramaPermissions(user?.role).area.create;
  const links =
    variant === "admin"
      ? ADMIN_LINKS
      : APP_LINKS.filter(
          // A tela de usuários do manager fica no menu da conta (UserMenu).
          (link) => link.key !== "areas" || canManageAreas,
        ).map((link, index) => ({
          // Numera depois de filtrar: sem Áreas (ex.: supervisor), a
          // sequência continua 1, 2, 3… sem pular número.
          ...link,
          label: `${index + 1}. ${link.label}`,
        }));
  const containerClassName =
    variant === "admin" ? "max-w-6xl" : "max-w-[1500px]";

  function isActive(key: string, href: string) {
    if (current) return current === key;
    return href === "/" ? pathname === "/" : pathname.startsWith(href);
  }

  function renderNav() {
    const isApp = variant === "app";
    return links.map(({ key, href, label, shortLabel, icon: Icon }) => {
      const active = isActive(key, href);

      return (
        <Link
          key={href}
          href={href}
          onPointerEnter={prefetchFor(key)}
          onFocus={prefetchFor(key)}
          aria-current={active ? "page" : undefined}
          className={cn(
            "inline-flex h-8 items-center gap-2 rounded-full px-3 text-sm font-medium whitespace-nowrap no-underline outline-none transition-[color,background-color,box-shadow,transform] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-white/40 motion-safe:active:scale-[0.97]",
            isApp && "px-2 min-[1400px]:px-3",
            active
              ? "bg-white/15 text-navy-foreground shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)]"
              : "text-navy-foreground/70 hover:bg-white/8 hover:text-navy-foreground",
          )}
        >
          <Icon className={cn("size-4", isApp && "hidden min-[1400px]:block")} />
          {isApp ? (
            // As abas do app só cabem por extenso em telas largas.
            <>
              <span className="2xl:hidden">{shortLabel}</span>
              <span className="hidden 2xl:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </Link>
      );
    });
  }

  function renderBottomNav() {
    return links.map(({ key, href, label, shortLabel, icon: Icon }) => {
      const active = isActive(key, href);

      return (
        <Link
          key={href}
          href={href}
          aria-label={label}
          // No toque não há hover: o pointerdown ainda adianta a busca antes do clique.
          onPointerDown={prefetchFor(key)}
          onFocus={prefetchFor(key)}
          // Com um modal aberto, fecha-o antes; se ele pedir confirmação, fica.
          onNavigate={(event) => {
            if (!closeOpenModals()) event.preventDefault();
          }}
          aria-current={active ? "page" : undefined}
          className={cn(
            "group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md text-[10px] leading-none font-medium no-underline max-[359px]:text-[9px] max-[359px]:tracking-tight outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-inset sm:text-xs",
            active
              ? "text-navy-foreground"
              : "text-navy-foreground/70 hover:text-navy-foreground",
          )}
        >
          <span
            className={cn(
              "flex h-7 w-full max-w-14 items-center justify-center rounded-full transition-[background-color,transform] duration-150 ease-out motion-safe:group-active:scale-[0.92]",
              active ? "bg-white/18" : "group-hover:bg-white/10",
            )}
          >
            <Icon className="size-5" />
          </span>
          <span className="max-w-full truncate leading-tight">
            {shortLabel}
          </span>
        </Link>
      );
    });
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/10 surface-navy-brand bg-navy/95 text-navy-foreground shadow-[0_1px_0_0_rgb(0_0_0/0.04),0_4px_16px_-8px_rgb(0_0_0/0.25)] supports-backdrop-filter:bg-navy/90 supports-backdrop-filter:backdrop-blur-md">
        <div
          className={cn(
            "mx-auto flex h-14 w-full items-center gap-4 px-4 sm:px-6",
            containerClassName,
          )}
        >
          <Link
            href={variant === "admin" ? "/user/dashboard" : "/"}
            aria-label="Jolivan PRS"
            className="flex min-w-0 shrink-0 items-end gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <JolivanLogo className="h-5 w-auto shrink-0" />
            <PrsWordmark
              className={cn(
                // Mesma altura de letra da logo (12px), alinhada pela base.
                // Em telas estreitas só cabe a logo ao lado do menu da conta.
                "h-3 w-auto shrink-0 opacity-80 max-sm:hidden",
                // Dá lugar às abas quando elas mal cabem no cabeçalho.
                variant === "app" && "lg:hidden xl:block",
              )}
            />
          </Link>

          <nav
            aria-label="Navegação principal"
            className={cn(
              "hidden items-center gap-1",
              variant === "admin" ? "md:flex" : "lg:flex",
            )}
          >
            {renderNav()}
          </nav>

          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle variant="navy" />
            {user ? (
              <UserMenu user={user} variant="navy" />
            ) : (
              <Link
                href="/sign-in"
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-navy-foreground/80 no-underline outline-none transition-colors hover:bg-white/10 hover:text-navy-foreground focus-visible:ring-2 focus-visible:ring-white/40"
              >
                <LogIn className="size-4" />
                Entrar
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Telas menores: abas fixas no rodapé, sempre por cima de tudo (modais e
          menus usam z-50 e param acima dela). O espaço reservado na página fica
          em `--bottom-nav-height` (globals.css), com os mesmos breakpoints. */}
      <nav
        aria-label="Navegação principal"
        data-bottom-nav={variant}
        className={cn(
          "fixed inset-x-0 bottom-0 z-60 h-(--bottom-nav-height) border-t border-white/10 surface-navy-brand bg-navy/95 shadow-[0_-4px_16px_-8px_rgb(0_0_0/0.25)] supports-backdrop-filter:bg-navy/90 supports-backdrop-filter:backdrop-blur-md pb-[env(safe-area-inset-bottom)] text-navy-foreground",
          variant === "admin" ? "md:hidden" : "lg:hidden",
        )}
      >
        <div className="mx-auto flex h-full max-w-2xl items-stretch px-1">
          {renderBottomNav()}
        </div>
      </nav>
    </>
  );
}
