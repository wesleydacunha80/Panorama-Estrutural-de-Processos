import "server-only";

import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { panoramaPermissions } from "@/lib/permissions";
import { impersonatorIsValid } from "@/lib/impersonator";
import type { PanoramaAccess } from "@/lib/panorama/access-rules";

export {
  editableScopeJson,
  mergeScopedDocument,
  restrictedAreaIds,
  sameDocument,
  scopeDocument,
  scopeStructure,
  validateChanges,
  withSavedSteps,
  type PanoramaAccess,
} from "@/lib/panorama/access-rules";

/**
 * Lê a sessão e, direto do banco, o perfil e o escopo atuais do usuário.
 * O perfil não vem do cookie de sessão (cache de até 5 min): assim uma troca de
 * perfil ou de áreas feita pelo admin vale na próxima requisição.
 */
export async function getPanoramaAccess(): Promise<PanoramaAccess | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      name: true,
      role: true,
      banned: true,
      areaScopes: { select: { areaId: true, access: true } },
      processScopes: { select: { processId: true, access: true } },
    },
  });
  if (!user || user.banned) return null;
  // Sessão impersonada cujo admin foi desativado, rebaixado ou excluído.
  if (!(await impersonatorIsValid(session.session.impersonatedBy))) return null;

  return {
    ...panoramaPermissions(user.role),
    userId: session.user.id,
    userName: user.name,
    areaIds: new Set(user.areaScopes.map((row) => row.areaId)),
    processIds: new Set(user.processScopes.map((row) => row.processId)),
    viewOnlyAreaIds: new Set(
      user.areaScopes.filter((row) => row.access === "view").map((row) => row.areaId),
    ),
    viewOnlyProcessIds: new Set(
      user.processScopes
        .filter((row) => row.access === "view")
        .map((row) => row.processId),
    ),
  };
}
