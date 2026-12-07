"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { cn } from "cn";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  APP_ROLES,
  ROLE_CAPABILITIES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLE_SCOPE,
  type AppRole,
} from "@/lib/permissions";
import type { PanoramaData, PanoramaStructure } from "@/lib/panorama/types";
import { ROLE_STYLE } from "./role-style";
import { ApiError, apiFetch, apiSave } from "@/lib/api";

/** "edit": pode editar (conforme o perfil); "view": só visualizar. */
export type AccessLevel = "edit" | "view";

export type ScopeEntry = { id: string; access: AccessLevel };

/**
 * Atribuições do usuário. Área sem processo marcado = todos os processos da
 * área, com o nível da área; processo marcado usa o próprio nível.
 */
export type UserScope = { areas: ScopeEntry[]; processes: ScopeEntry[] };

export const EMPTY_SCOPE: UserScope = { areas: [], processes: [] };

/** Áreas e processos para o admin selecionar o acesso do usuário. */
export function usePanoramaStructure(enabled: boolean) {
  return useQuery({
    queryKey: ["admin-panorama-structure"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<PanoramaStructure> => {
      const response = await apiFetch("/api/panorama/structure", { cache: "no-store" });
      if (response.ok) return ((await response.json()) as { data: PanoramaStructure }).data;
      // 404: a hospedagem que atendeu ainda está numa versão sem a rota (deploys
      // do failover não são simultâneos). Usa o documento inteiro, como antes.
      if (response.status !== 404) {
        throw new ApiError("Não foi possível carregar as áreas e processos.", response.status);
      }
      const fallback = await apiFetch("/api/panorama", { cache: "no-store" });
      if (!fallback.ok) throw new ApiError("Não foi possível carregar as áreas e processos.", fallback.status);
      const { areas, processes } = ((await fallback.json()) as { data: PanoramaData }).data;
      return { areas, processes };
    },
  });
}

export async function fetchUserScope(userId: string): Promise<UserScope> {
  const response = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/scope`, {
    cache: "no-store",
  });
  if (!response.ok) throw new ApiError("Não foi possível carregar as áreas e processos liberados.", response.status);
  return (await response.json()) as UserScope;
}

export async function saveUserScope(userId: string, scope: UserScope) {
  const response = await apiSave(`/api/admin/users/${encodeURIComponent(userId)}/scope`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scope),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Não foi possível salvar as áreas e processos liberados.");
  }
  return (await response.json()) as UserScope;
}

/** Perfis com acesso total não guardam áreas/processos liberados. */
export function scopeForRole(role: AppRole, scope: UserScope): UserScope {
  return ROLE_SCOPE[role] === "all" ? EMPTY_SCOPE : scope;
}

export function hasScope(scope: UserScope) {
  return scope.areas.length > 0 || scope.processes.length > 0;
}

/** Mensagem de erro quando o perfil exige área e nenhuma foi escolhida. */
export function scopeError(role: AppRole, scope: UserScope): string | null {
  if (ROLE_SCOPE[role] === "areas" && scope.areas.length === 0) {
    return "Selecione pelo menos uma área.";
  }
  return null;
}

const selectClassName =
  "h-9 rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const levelSelectClassName =
  "h-7 shrink-0 rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";

function LevelSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: AccessLevel;
  onChange: (value: AccessLevel) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as AccessLevel)}
      className={levelSelectClassName}
    >
      <option value="edit">Editar</option>
      <option value="view">Só visualizar</option>
    </select>
  );
}

/** Quadro destacado com o que o perfil escolhido pode e não pode fazer. */
function RoleSummary({ id, role }: { id: string; role: AppRole }) {
  const { callout, icon: Icon } = ROLE_STYLE[role];
  const { can, cannot } = ROLE_CAPABILITIES[role];

  return (
    <div
      id={id}
      aria-live="polite"
      className={cn("flex flex-col gap-2.5 rounded-lg border p-3", callout)}
    >
      <div className="flex items-start gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-background/70 ring-1 ring-current/15">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold">{ROLE_LABELS[role]}</p>
          <p className="text-xs opacity-80">{ROLE_DESCRIPTIONS[role]}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">Pode</p>
          <ul className="flex flex-col gap-1">
            {can.map((item) => (
              <li key={item} className="flex items-start gap-1.5 text-xs">
                <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        {cannot.length ? (
          <div className="flex flex-col gap-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">Não pode</p>
            <ul className="flex flex-col gap-1">
              {cannot.map((item) => (
                <li key={item} className="flex items-start gap-1.5 text-xs">
                  <X className="mt-0.5 size-3.5 shrink-0 text-destructive" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Seleção de perfil e, para supervisor e user, das áreas e processos
 * liberados para o usuário, cada um com nível "Editar" ou "Só visualizar".
 */
export function UserRoleFields({
  idPrefix,
  role,
  onRoleChange,
  scope,
  onScopeChange,
  error,
  disabled,
  roles = APP_ROLES,
}: {
  /** Perfis oferecidos (manager não vê "Admin"). */
  roles?: AppRole[];
  idPrefix: string;
  role: AppRole;
  onRoleChange: (role: AppRole) => void;
  scope: UserScope;
  onScopeChange: (scope: UserScope) => void;
  error?: string;
  disabled?: boolean;
}) {
  const kind = ROLE_SCOPE[role];
  const { data, isPending, isError } = usePanoramaStructure(kind !== "all");

  const areaEntry = (id: string) => scope.areas.find((item) => item.id === id);
  const processEntry = (id: string) => scope.processes.find((item) => item.id === id);

  function processesOf(areaId: string) {
    return (data?.processes ?? []).filter((process) => process.areaId === areaId);
  }

  function toggleArea(areaId: string, checked: boolean) {
    const areaProcessIds = new Set(processesOf(areaId).map((process) => process.id));
    onScopeChange({
      areas: checked
        ? [...scope.areas.filter((item) => item.id !== areaId), { id: areaId, access: "edit" }]
        : scope.areas.filter((item) => item.id !== areaId),
      // Ao desmarcar a área, os processos dela saem junto.
      processes: checked
        ? scope.processes
        : scope.processes.filter((item) => !areaProcessIds.has(item.id)),
    });
  }

  function setAreaLevel(areaId: string, access: AccessLevel) {
    onScopeChange({
      ...scope,
      areas: scope.areas.map((item) => (item.id === areaId ? { ...item, access } : item)),
    });
  }

  function toggleProcess(processId: string, checked: boolean, defaultLevel: AccessLevel) {
    onScopeChange({
      ...scope,
      processes: checked
        ? [
            ...scope.processes.filter((item) => item.id !== processId),
            { id: processId, access: defaultLevel },
          ]
        : scope.processes.filter((item) => item.id !== processId),
    });
  }

  function setProcessLevel(processId: string, access: AccessLevel) {
    onScopeChange({
      ...scope,
      processes: scope.processes.map((item) =>
        item.id === processId ? { ...item, access } : item,
      ),
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${idPrefix}-role`}>Perfil</Label>
        <select
          id={`${idPrefix}-role`}
          value={role}
          disabled={disabled}
          onChange={(event) => onRoleChange(event.target.value as AppRole)}
          className={selectClassName}
          aria-describedby={`${idPrefix}-role-hint`}
        >
          {roles.map((item) => (
            <option key={item} value={item}>
              {ROLE_LABELS[item]}
            </option>
          ))}
        </select>
        <RoleSummary id={`${idPrefix}-role-hint`} role={role} />
      </div>

      {kind !== "all" ? (
        <fieldset className="flex flex-col gap-2" disabled={disabled}>
          <legend className="mb-1 text-sm font-medium">
            Áreas e processos liberados para este usuário
          </legend>
          <p className="text-xs text-muted-foreground">
            Selecione as áreas e, se quiser limitar, os processos dentro delas
            que este usuário pode acessar (área sem processo marcado libera
            todos). Independe do campo Gestor do processo. Em cada um, escolha{" "}
            <strong>Editar</strong> ou <strong>Só visualizar</strong> — para quem
            não atua diretamente no processo, mas precisa acompanhá-lo.
          </p>
          {isPending ? (
            <p className="text-xs text-muted-foreground">Carregando áreas…</p>
          ) : isError ? (
            <p className="text-xs text-destructive">
              Não foi possível carregar as áreas e processos.
            </p>
          ) : (data?.areas.length ?? 0) === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhuma área cadastrada no Panorama.
            </p>
          ) : (
            <div className="flex flex-col divide-y rounded-md border">
              {data?.areas.map((area) => {
                const entry = areaEntry(area.id);
                const areaProcesses = processesOf(area.id);
                const selectedCount = areaProcesses.filter((process) =>
                  processEntry(process.id),
                ).length;
                return (
                  <div key={area.id} className="flex flex-col gap-1.5 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <label className="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium">
                        <Checkbox
                          checked={Boolean(entry)}
                          onCheckedChange={(checked) => toggleArea(area.id, checked)}
                        />
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: area.color }}
                        />
                        <span className="truncate">{area.name}</span>
                        {entry ? (
                          <span className="shrink-0 text-xs font-normal text-muted-foreground">
                            {selectedCount === 0
                              ? "· todos os processos"
                              : `· ${selectedCount} de ${areaProcesses.length}`}
                          </span>
                        ) : null}
                      </label>
                      {/* O nível da área vale para "todos os processos" e para
                          criar processos nela (supervisor). */}
                      {entry ? (
                        <LevelSelect
                          label={`Acesso à área ${area.name}`}
                          value={entry.access}
                          onChange={(value) => setAreaLevel(area.id, value)}
                        />
                      ) : null}
                    </div>
                    {entry ? (
                      areaProcesses.length === 0 ? (
                        <p className="pl-6 text-xs text-muted-foreground">
                          Sem processos nesta área.
                        </p>
                      ) : (
                        <div className="flex flex-col gap-1 pl-6">
                          {areaProcesses.map((process) => {
                            const selected = processEntry(process.id);
                            return (
                              <div key={process.id} className="flex items-center gap-2">
                                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                                  <Checkbox
                                    checked={Boolean(selected)}
                                    onCheckedChange={(checked) =>
                                      toggleProcess(process.id, checked, entry.access)
                                    }
                                  />
                                  <span className="truncate">{process.name}</span>
                                </label>
                                {selected ? (
                                  <LevelSelect
                                    label={`Acesso ao processo ${process.name}`}
                                    value={selected.access}
                                    onChange={(value) => setProcessLevel(process.id, value)}
                                  />
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
        </fieldset>
      ) : null}
    </div>
  );
}
