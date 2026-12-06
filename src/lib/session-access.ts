import { canRegisterUsers, panoramaPermissions, toAppRole } from "@/lib/permissions";

/**
 * Regras de acesso por área (as mesmas que as páginas aplicavam no servidor):
 * - `user`: qualquer sessão;
 * - `admin`: somente admin (demais vão ao dashboard);
 * - `areas`: perfis que gerenciam áreas;
 * - `register-users`: perfis não-admin com `user:create`.
 */
export type SessionRequirement = "user" | "admin" | "areas" | "register-users";

/** Para onde mandar a sessão com esse perfil; `null` = pode ficar. */
export function redirectFor(requirement: SessionRequirement, role: string | null | undefined) {
  const appRole = toAppRole(role);
  switch (requirement) {
    case "admin":
      return appRole === "admin" ? null : "/user/dashboard";
    case "areas":
      return panoramaPermissions(appRole).area.create ? null : "/user/panorama";
    case "register-users":
      if (appRole === "admin") return "/admin";
      return canRegisterUsers(appRole) ? null : "/user/panorama";
    default:
      return null;
  }
}
