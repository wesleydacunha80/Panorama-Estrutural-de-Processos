"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Ellipsis,
  Eye,
  KeyRound,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  VenetianMask,
  X,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebouncedCallback } from "@/hooks/use-debounced-callback";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { FacetedFilter } from "@/components/panorama/faceted-filter";
import { SelectFilter } from "@/components/panorama/select-filter";
import {
  ASSIGNABLE_ROLES,
  MANAGEABLE_ROLES,
  ROLE_LABELS,
  ROLE_SCOPE,
  canManageUsers,
  canSetPassword,
  canToggleActive,
  editableRoles,
  toAppRole,
  type AppRole,
} from "@/lib/permissions";
import type { PanoramaStructure } from "@/lib/panorama/types";
import { useRealtime } from "@/hooks/use-realtime";
import { ChangePasswordDialog } from "./change-password-dialog";
import { EditUserDialog } from "./edit-user-dialog";
import { ToggleUserActiveDialog } from "./toggle-user-active-dialog";
import { ImpersonateUserDialog } from "./impersonate-user-dialog";
import { CreateUserForm } from "./novo-usuario/create-user-form";
import { ROLE_STYLE } from "./role-style";
import { usePanoramaStructure, type UserScope } from "./user-role-fields";
import { ApiError, apiFetch } from "@/lib/api";

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  role?: string | null;
  /** Conta desativada (não consegue entrar). */
  banned: boolean;
  scope: UserScope;
};

type UsersPage = {
  users: ManagedUser[];
  /** Total com os filtros aplicados. */
  total: number;
  /** Total de contas, sem filtros. */
  totalAll: number;
  adminCount: number;
  nextOffset: number | null;
};

type UsersFilters = {
  q: string;
  role: string;
  /** "active", "inactive" ou "" (todos). */
  status: string;
  areas: string[];
  processes: string[];
};

const PAGE_SIZE = 25;

/** Por padrão a lista mostra só as contas ativas. */
const DEFAULT_STATUS = "active";

const STATUS_OPTIONS = [
  { value: "active", label: "Ativos", color: "var(--success)", icon: UserCheck },
  { value: "inactive", label: "Inativos", color: "var(--destructive)", icon: UserX },
];

/** Uma página da lista; busca e filtros são aplicados no servidor. */
async function fetchUsersPage(filters: UsersFilters, offset: number): Promise<UsersPage> {
  const params = new URLSearchParams({ offset: String(offset), limit: String(PAGE_SIZE) });
  if (filters.q) params.set("q", filters.q);
  if (filters.role) params.set("role", filters.role);
  if (filters.status) params.set("status", filters.status);
  for (const area of filters.areas) params.append("area", area);
  for (const process of filters.processes) params.append("process", process);
  const response = await apiFetch(`/api/admin/users?${params}`, { cache: "no-store" });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(body?.error ?? `Erro ${response.status}.`, response.status);
  }
  return (await response.json()) as UsersPage;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase() || "?";
}

function RoleBadge({ role }: { role?: string | null }) {
  const appRole = toAppRole(role);
  const { className, icon: Icon } = ROLE_STYLE[appRole];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1",
        className,
      )}
    >
      <Icon className="size-3" aria-hidden="true" />
      {ROLE_LABELS[appRole]}
    </span>
  );
}

type UserAccess =
  | { kind: "all" }
  /** Estrutura do Panorama ainda carregando: não dá para resolver as áreas. */
  | { kind: "loading" }
  /** Estrutura do Panorama não carregou (erro na requisição). */
  | { kind: "unavailable" }
  | {
      kind: "scoped";
      areas: {
        id: string;
        name: string;
        color: string;
        viewOnly: boolean;
        /** Processos selecionados (vazio = todos os processos da área). */
        processes: { id: string; name: string; viewOnly: boolean }[];
      }[];
      /** IDs de todos os processos que o usuário acessa. */
      processIds: Set<string>;
    };

/** Resolve as áreas/processos liberados de um usuário contra o Panorama atual. */
function resolveAccess(
  role: string | null | undefined,
  scope: UserScope | undefined,
  structure: PanoramaStructure | undefined,
  structureFailed = false,
): UserAccess {
  if (ROLE_SCOPE[toAppRole(role)] === "all") return { kind: "all" };
  // Sem a estrutura, nenhuma área seria encontrada e o usuário apareceria como
  // "Nenhuma área liberada" até a requisição terminar.
  if (!structure) return structureFailed ? { kind: "unavailable" } : { kind: "loading" };
  const areaById = new Map(structure?.areas.map((area) => [area.id, area]));
  const selected = new Map(scope?.processes.map((item) => [item.id, item.access]));
  const processIds = new Set<string>();
  const areas = (scope?.areas ?? []).flatMap((entry) => {
    const area = areaById.get(entry.id);
    if (!area) return [];
    const areaProcesses = (structure?.processes ?? []).filter(
      (process) => process.areaId === area.id,
    );
    const picked = areaProcesses.filter((process) => selected.has(process.id));
    for (const process of picked.length ? picked : areaProcesses) {
      processIds.add(process.id);
    }
    return [
      {
        id: area.id,
        name: area.name,
        color: area.color,
        viewOnly: entry.access === "view",
        processes: picked.map((process) => ({
          id: process.id,
          name: process.name,
          viewOnly: selected.get(process.id) === "view",
        })),
      },
    ];
  });
  return { kind: "scoped", areas, processIds };
}

function AccessSummary({ access }: { access: UserAccess }) {
  if (access.kind === "all") {
    return <span className="text-xs text-muted-foreground">Todas as áreas</span>;
  }
  if (access.kind === "loading") {
    return <Skeleton className="h-5 w-32" aria-label="Carregando áreas liberadas" />;
  }
  if (access.kind === "unavailable") {
    return <span className="text-xs text-muted-foreground">Áreas indisponíveis</span>;
  }
  if (access.areas.length === 0) {
    return <span className="text-xs text-destructive">Nenhuma área liberada</span>;
  }
  return (
    <ul className="flex flex-wrap gap-1">
      {access.areas.map((area) => {
        const title = area.processes.length
          ? area.processes
              .map((process) => `${process.name}${process.viewOnly ? " (só visualizar)" : ""}`)
              .join("\n")
          : `Todos os processos${area.viewOnly ? " (só visualizar)" : ""}`;
        return (
          <li
            key={area.id}
            title={title}
            className="inline-flex max-w-56 items-center gap-1 rounded-md border bg-card px-1.5 py-0.5 text-[11px]"
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: area.color }}
            />
            <span className="truncate font-medium">{area.name}</span>
            <span className="shrink-0 text-muted-foreground">
              {area.processes.length
                ? `· ${area.processes.length} ${area.processes.length === 1 ? "processo" : "processos"}`
                : "· todos"}
            </span>
            {area.processes.length === 0 && area.viewOnly ? (
              <Eye className="size-3 shrink-0 text-muted-foreground" aria-label="Só visualizar" />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type RowDialog = "password" | "toggle" | "impersonate";

/**
 * Ações secundárias da linha num menu "...": Editar fica visível como ação
 * primária. Os dialogs são controlados aqui; o item só pede a abertura e o
 * foco volta ao gatilho do menu quando o dialog fecha.
 */
function UserRowMenu({
  user,
  isSelf,
  canPassword,
  canToggle,
  canImpersonate,
  onSuccess,
}: {
  user: ManagedUser;
  isSelf: boolean;
  canPassword: boolean;
  canToggle: boolean;
  canImpersonate: boolean;
  onSuccess: (message: string) => void;
}) {
  const [dialog, setDialog] = useState<RowDialog | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // O menu fecha ao clicar no item; sem isto ele devolveria o foco ao gatilho
  // depois que o dialog já o capturou.
  const openingDialogRef = useRef(false);

  // Sem ações secundárias, reserva o espaço do "..." (size-7 = Button icon-sm)
  // para o "Editar" ficar alinhado com o das outras linhas.
  if (!canPassword && !canToggle && !canImpersonate) {
    return <span aria-hidden="true" className="size-7 shrink-0" />;
  }

  function openDialog(next: RowDialog) {
    openingDialogRef.current = true;
    setDialog(next);
  }

  function dialogOpenChange(kind: RowDialog) {
    return (open: boolean) => {
      if (open) setDialog(kind);
      else setDialog((current) => (current === kind ? null : current));
    };
  }

  const itemClass = "pointer-coarse:min-h-11";

  return (
    <>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) openingDialogRef.current = false;
        }}
      >
        <DropdownMenuTrigger
          ref={triggerRef}
          aria-label={`Mais ações para ${user.name}`}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative text-muted-foreground pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']"
            />
          }
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-auto min-w-44 *:data-[slot=dropdown-menu-item]:whitespace-nowrap"
          finalFocus={() => !openingDialogRef.current}
        >
          {canPassword ? (
            <DropdownMenuItem
              className={itemClass}
              onClick={() => openDialog("password")}
            >
              <KeyRound aria-hidden="true" />
              Alterar senha
            </DropdownMenuItem>
          ) : null}
          {canImpersonate ? (
            <DropdownMenuItem
              className={itemClass}
              onClick={() => openDialog("impersonate")}
            >
              <VenetianMask aria-hidden="true" />
              Entrar como
            </DropdownMenuItem>
          ) : null}
          {canToggle ? (
            <>
              {canPassword || canImpersonate ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem
                className={itemClass}
                variant={user.banned ? "default" : "destructive"}
                onClick={() => openDialog("toggle")}
              >
                {user.banned ? (
                  <UserCheck aria-hidden="true" />
                ) : (
                  <UserX aria-hidden="true" />
                )}
                {user.banned ? "Ativar conta" : "Desativar conta"}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {canPassword ? (
        <ChangePasswordDialog
          user={user}
          isSelf={isSelf}
          open={dialog === "password"}
          onOpenChange={dialogOpenChange("password")}
          finalFocus={triggerRef}
          onSuccess={onSuccess}
        />
      ) : null}
      {canToggle ? (
        <ToggleUserActiveDialog
          user={user}
          open={dialog === "toggle"}
          onOpenChange={dialogOpenChange("toggle")}
          finalFocus={triggerRef}
          onSuccess={onSuccess}
        />
      ) : null}
      {canImpersonate ? (
        <ImpersonateUserDialog
          user={user}
          open={dialog === "impersonate"}
          onOpenChange={dialogOpenChange("impersonate")}
          finalFocus={triggerRef}
        />
      ) : null}
    </>
  );
}

function UserRow({
  user,
  isSelf,
  access,
  canManage,
  viewerRole,
}: {
  user: ManagedUser;
  isSelf: boolean;
  access: UserAccess;
  canManage: boolean;
  viewerRole: AppRole;
}) {
  const targetRole = toAppRole(user.role);
  const [success, setSuccess] = useState<string | null>(null);

  return (
    <TableRow>
      <TableCell>
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground"
          >
            {initials(user.name)}
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">
              <span className="truncate">{user.name}</span>
              {isSelf ? (
                <span className="text-xs font-normal text-muted-foreground">
                  (você)
                </span>
              ) : null}
              {user.banned ? (
                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                  Desativado
                </span>
              ) : null}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {user.email}
            </p>
            {success ? (
              <p
                role="status"
                className="mt-1 text-xs font-medium text-success"
              >
                {success}
              </p>
            ) : null}
          </div>
        </div>
      </TableCell>
      <TableCell>
        <RoleBadge role={user.role} />
      </TableCell>
      <TableCell className="whitespace-normal">
        <AccessSummary access={access} />
      </TableCell>
      {canManage ? (
        <TableCell className="text-right">
          <div className="flex items-center justify-end gap-1">
            <EditUserDialog
              user={user}
              roles={editableRoles(viewerRole, targetRole, isSelf)}
              onSuccess={setSuccess}
            />
            <UserRowMenu
              user={user}
              isSelf={isSelf}
              canPassword={canSetPassword(viewerRole, targetRole, isSelf)}
              canToggle={canToggleActive(viewerRole, targetRole, isSelf)}
              canImpersonate={
                viewerRole === "admin" &&
                !isSelf &&
                targetRole !== "admin" &&
                !user.banned
              }
              onSuccess={setSuccess}
            />
          </div>
        </TableCell>
      ) : null}
    </TableRow>
  );
}

/**
 * Lista de usuários + registro. O admin gerencia todas as contas; o manager vê,
 * edita e registra as de `ASSIGNABLE_ROLES` (inclui managers) e só redefine
 * senha/ativa/desativa as de `SUBORDINATE_ROLES` (e a própria senha). O servidor
 * revalida as regras.
 */
/** Linhas de carregamento no mesmo formato de `UserRow`. */
function UserRowsSkeleton({ rows, canManage }: { rows: number; canManage: boolean }) {
  return Array.from({ length: rows }, (_, index) => (
    <TableRow key={index} aria-hidden="true" className="hover:bg-transparent">
      <TableCell>
        <div className="flex items-center gap-3">
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-3.5 w-36" />
            <Skeleton className="h-3 w-48" />
          </div>
        </div>
      </TableCell>
      <TableCell>
        <Skeleton className="h-5 w-20 rounded-full" />
      </TableCell>
      <TableCell>
        <div className="flex gap-1">
          <Skeleton className="h-5 w-28" />
          {index % 2 === 0 ? <Skeleton className="h-5 w-20" /> : null}
        </div>
      </TableCell>
      {canManage ? (
        <TableCell>
          <div className="flex justify-end gap-1">
            <Skeleton className="h-7 w-20" />
            <Skeleton className="size-7" />
          </div>
        </TableCell>
      ) : null}
    </TableRow>
  ));
}

export function UsersScreen({
  currentUserId,
  currentRole,
}: {
  currentUserId: string;
  currentRole?: string | null;
}) {
  const viewerRole = toAppRole(currentRole);
  const isAdmin = viewerRole === "admin";
  const canManage = canManageUsers(viewerRole);
  const allowedRoles = ASSIGNABLE_ROLES[viewerRole];
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const updateDebouncedSearch = useDebouncedCallback(setDebouncedSearch, 300);
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState(DEFAULT_STATUS);
  const [areaFilter, setAreaFilter] = useState<string[]>([]);
  const [processFilter, setProcessFilter] = useState<string[]>([]);

  const filters: UsersFilters = {
    q: debouncedSearch.trim(),
    role: roleFilter,
    status: statusFilter,
    areas: areaFilter,
    processes: processFilter,
  };

  // Lista paginada: cada filtro gera sua própria chave; a chave começa com
  // "admin-users" para ser invalidada ao criar/editar e pelo tempo real.
  const {
    data,
    isPending,
    isError,
    error,
    isFetching,
    isPlaceholderData,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["admin-users", "list", filters],
    queryFn: ({ pageParam }) => fetchUsersPage(filters, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextOffset ?? undefined,
    // Ao mudar filtro, mantém a lista anterior na tela até a nova chegar.
    placeholderData: keepPreviousData,
  });

  const users = useMemo(() => data?.pages.flatMap((page) => page.users) ?? [], [data]);
  const firstPage = data?.pages[0];
  const total = firstPage?.total ?? 0;
  const totalAll = firstPage?.totalAll ?? 0;
  const adminCount = firstPage?.adminCount ?? 0;

  // Tempo real entre admins: novo usuário/edição de outro admin atualiza a lista.
  const queryClient = useQueryClient();
  useRealtime((event) => {
    if (event.topic === "users") {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    }
  });

  // Carrega a próxima página quando o fim da tabela aparece na tela.
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, users.length]);

  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Estrutura do Panorama: nomes/cores das áreas e processos (filtros e coluna).
  const { data: structure, isError: structureFailed } = usePanoramaStructure(true);

  const accessByUser = useMemo(
    () =>
      new Map(
        users.map((user) => [
          user.id,
          resolveAccess(user.role, user.scope, structure, structureFailed),
        ]),
      ),
    [structure, structureFailed, users],
  );

  const roleOptions = MANAGEABLE_ROLES[viewerRole].map((role) => ({
    value: role,
    label: ROLE_LABELS[role],
    color: ROLE_STYLE[role].color,
    icon: ROLE_STYLE[role].icon,
  }));
  const areaOptions = (structure?.areas ?? []).map((area) => ({
    value: area.id,
    label: area.name,
    color: area.color,
  }));
  // Com áreas escolhidas, os processos ficam limitados a elas (igual ao Plano de Ação).
  const processOptions = (structure?.processes ?? [])
    .filter((process) => !areaFilter.length || areaFilter.includes(process.areaId))
    .map((process) => ({
      value: process.id,
      label: process.name,
      icon: process.icon,
      color: structure?.areas.find((area) => area.id === process.areaId)?.color,
    }));

  function handleSearchChange(value: string) {
    setSearch(value);
    updateDebouncedSearch(value);
  }

  function handleAreaChange(next: string[]) {
    setAreaFilter(next);
    // Remove processos que não pertencem mais às áreas escolhidas.
    if (next.length) {
      const allowed = new Set(
        (structure?.processes ?? [])
          .filter((process) => next.includes(process.areaId))
          .map((process) => process.id),
      );
      setProcessFilter((current) => current.filter((id) => allowed.has(id)));
    }
  }

  const filtersActive =
    search.trim() !== "" ||
    roleFilter !== "" ||
    statusFilter !== DEFAULT_STATUS ||
    areaFilter.length > 0 ||
    processFilter.length > 0;

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setRoleFilter("");
    setStatusFilter(DEFAULT_STATUS);
    setAreaFilter([]);
    setProcessFilter([]);
  }

  return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            {isAdmin ? (
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Administração
              </p>
            ) : null}
            <h1 className="text-2xl font-semibold tracking-tight">
              Usuários
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              {isAdmin
                ? "Liste as contas cadastradas, registre novos usuários, ative ou desative contas e redefina a senha de acesso."
                : `Veja e edite as contas do seu nível e dos perfis abaixo (${allowedRoles
                    .map((role) => ROLE_LABELS[role])
                    .join(", ")}). Registro, ativação e senha valem só para os perfis abaixo, além da sua própria senha.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-background px-3 py-1 text-xs font-medium text-muted-foreground ring-1 ring-foreground/10">
              <Users className="size-3.5" />
              {isPending ? (
                <Skeleton className="h-3 w-24" />
              ) : (
                <>
                  {totalAll} {totalAll === 1 ? "conta" : "contas"}
                  {isAdmin ? (
                    <>
                      <span aria-hidden="true">·</span>
                      {adminCount} {adminCount === 1 ? "admin" : "admins"}
                    </>
                  ) : null}
                </>
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw
                data-icon="inline-start"
                className={cn(isFetching && "animate-spin")}
              />
              Atualizar
            </Button>
            <Sheet open={isCreateOpen} onOpenChange={setIsCreateOpen}>
              <SheetTrigger render={<Button size="sm" />}>
                <UserPlus data-icon="inline-start" />
                Registrar usuário
              </SheetTrigger>
              <SheetContent side="right" className="w-full gap-0 sm:max-w-lg">
                <SheetHeader className="border-b">
                  <SheetTitle>Registrar usuário</SheetTitle>
                  <SheetDescription>
                    Crie uma nova conta, escolha o perfil e, para supervisor
                    ou usuário, as áreas e processos que ele acessa.
                  </SheetDescription>
                </SheetHeader>
                <div className="flex-1 overflow-y-auto p-4">
                  <CreateUserForm
                    allowedRoles={allowedRoles}
                    onSuccess={() => setIsCreateOpen(false)}
                    onCancel={() => setIsCreateOpen(false)}
                  />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>

        <Card>
          <CardHeader className="border-b">
            <CardTitle className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Users className="size-4" />
              </span>
              Usuários cadastrados
            </CardTitle>
            <CardDescription>
              {canManage
                ? "Busque e filtre por situação, perfil, área ou processo; edite dados, perfil, acessos ou senha e ative ou desative contas."
                : "Busque e filtre por situação, perfil, área ou processo."}
            </CardDescription>
          </CardHeader>
          <div
            role="toolbar"
            aria-label="Busca e filtros de usuários"
            className="flex flex-col gap-2 border-b px-4 pb-4"
          >
            <div className="relative w-full sm:max-w-lg">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Buscar por nome ou e-mail…"
                className="pl-9"
                aria-label="Buscar usuários"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SelectFilter
                label="Situação"
                allLabel="Todos"
                options={STATUS_OPTIONS}
                value={statusFilter}
                onValueChange={setStatusFilter}
                className="w-full sm:w-36 sm:shrink-0"
              />
              <SelectFilter
                label="Perfil"
                allLabel="Todos os perfis"
                options={roleOptions}
                value={roleFilter}
                onValueChange={setRoleFilter}
                className="w-full sm:w-44 sm:shrink-0"
              />
              <FacetedFilter
                label="Áreas"
                allLabel={`Todas as Áreas (${areaOptions.length})`}
                searchPlaceholder="Buscar área..."
                emptyText="Nenhuma área encontrada."
                options={areaOptions}
                value={areaFilter}
                onValueChange={handleAreaChange}
                className="w-full sm:w-52 sm:shrink-0"
              />
              <FacetedFilter
                label="Processos"
                allLabel={`Todos os Processos (${processOptions.length})`}
                searchPlaceholder="Buscar processo..."
                emptyText="Nenhum processo encontrado."
                options={processOptions}
                value={processFilter}
                onValueChange={setProcessFilter}
                className="w-full sm:w-60 sm:shrink-0"
              />
              {filtersActive ? (
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span className="whitespace-nowrap tabular-nums" aria-live="polite">
                    {total}{" "}
                    {total === 1 ? "usuário encontrado" : "usuários encontrados"}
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
          <CardContent className="p-0">
            {isPending ? (
              <div role="status" aria-label="Carregando usuários">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Usuário</TableHead>
                      <TableHead>Perfil</TableHead>
                      <TableHead>Áreas e processos</TableHead>
                      {canManage ? (
                        <TableHead className="text-right">Ações</TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <UserRowsSkeleton rows={6} canManage={canManage} />
                  </TableBody>
                </Table>
              </div>
            ) : isError ? (
              <div className="flex flex-col items-start gap-3 px-4 py-8">
                <p className="text-sm text-destructive">
                  Não foi possível carregar os usuários.
                  {error?.message ? ` (${error.message})` : null}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void refetch()}
                >
                  Tentar novamente
                </Button>
              </div>
            ) : totalAll === 0 ? (
              <p className="px-4 py-8 text-sm text-muted-foreground">
                Nenhuma conta cadastrada ainda. Registre a primeira.
              </p>
            ) : users.length === 0 ? (
              <div className="flex flex-col items-start gap-3 px-4 py-8">
                <p className="text-sm text-muted-foreground">
                  Nenhum usuário encontrado para os filtros aplicados.
                </p>
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  Limpar filtros
                </Button>
              </div>
            ) : (
              <div
                className={cn(
                  "transition-opacity",
                  isPlaceholderData && "pointer-events-none opacity-60",
                )}
                aria-busy={isPlaceholderData || undefined}
              >
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Usuário</TableHead>
                      <TableHead>Perfil</TableHead>
                      <TableHead>Áreas e processos</TableHead>
                      {canManage ? (
                        <TableHead className="text-right">Ações</TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((user) => (
                      <UserRow
                        key={user.id}
                        user={user}
                        isSelf={user.id === currentUserId}
                        access={accessByUser.get(user.id) ?? { kind: "all" }}
                        canManage={canManage}
                        viewerRole={viewerRole}
                      />
                    ))}
                    {isFetchingNextPage ? (
                      <UserRowsSkeleton rows={3} canManage={canManage} />
                    ) : null}
                  </TableBody>
                </Table>
                {/* Rodapé: carrega mais ao rolar (sentinela) ou pelo botão. */}
                <div
                  ref={sentinelRef}
                  className="flex items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground"
                >
                  <span className="tabular-nums" aria-live="polite">
                    Mostrando {users.length} de {total}
                  </span>
                  {hasNextPage ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void fetchNextPage()}
                      disabled={isFetchingNextPage}
                    >
                      {isFetchingNextPage ? "Carregando..." : "Carregar mais"}
                    </Button>
                  ) : null}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
  );
}
