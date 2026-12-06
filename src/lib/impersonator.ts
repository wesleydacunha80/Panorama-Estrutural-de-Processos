import { prisma } from "@/lib/prisma";
import { toAppRole } from "@/lib/permissions";

/**
 * Sessão impersonada só vale enquanto quem a abriu continua admin ativo.
 * Sem `impersonatedBy` (sessão normal), sempre válida.
 */
export async function impersonatorIsValid(impersonatedBy: unknown): Promise<boolean> {
  if (impersonatedBy == null) return true;
  if (typeof impersonatedBy !== "string") return false;
  const admin = await prisma.user.findUnique({
    where: { id: impersonatedBy },
    select: { role: true, banned: true },
  });
  return Boolean(admin && !admin.banned && toAppRole(admin.role) === "admin");
}

/** Encerra as sessões impersonadas abertas por `adminId`. */
export async function revokeImpersonationsBy(adminId: string) {
  await prisma.session.deleteMany({ where: { impersonatedBy: adminId } });
}
