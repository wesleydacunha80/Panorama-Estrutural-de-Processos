import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { admin } from "better-auth/plugins/admin";
import { bearer } from "better-auth/plugins/bearer";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/lib/prisma";
import { rateLimitStorage } from "@/lib/rate-limit-storage";
import { impersonatorIsValid, revokeImpersonationsBy } from "@/lib/impersonator";
import { emitRealtimeEvent } from "@/lib/realtime";
import { DESKTOP_ORIGINS } from "@/lib/desktop-origins";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import {
  ac,
  ASSIGNABLE_ROLES,
  MANAGEABLE_ROLES,
  canSetPassword,
  canToggleActive,
  editableRoles,
  DEFAULT_ROLE,
  roles,
  toAppRole,
} from "@/lib/permissions";

// Na Vercel, as variáveis de sistema abaixo são definidas automaticamente
// (https://vercel.com/docs/environment-variables/system-environment-variables).
// Elas permitem login em produção e em cada deploy de preview sem configurar
// uma URL por deploy.
const vercelEnv = process.env.VERCEL_ENV; // "production" | "preview" | "development"
const vercelOrigins = [
  process.env.VERCEL_URL, // URL única deste deploy
  process.env.VERCEL_BRANCH_URL, // URL fixa da branch (previews)
  process.env.VERCEL_PROJECT_PRODUCTION_URL, // domínio de produção
]
  .filter((host): host is string => Boolean(host))
  .map((host) => `https://${host}`);

// Em preview, a URL base é a do próprio deploy; em produção, BETTER_AUTH_URL
// (ou o domínio de produção da Vercel, se ela não for definida).
const vercelBaseURL =
  vercelEnv === "preview"
    ? vercelOrigins[1] ?? vercelOrigins[0]
    : process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined;

const configuredOrigin =
  (vercelEnv === "preview" ? vercelBaseURL : process.env.BETTER_AUTH_URL) ??
  process.env.BETTER_AUTH_URL ??
  vercelBaseURL ??
  "http://localhost:3000";

// No GitHub Codespace o browser acessa https://<name>-<porta>.<domínio>,
// não http://localhost:<porta>. O Better Auth precisa confiar nessa origem.
const codespaceName = process.env.CODESPACE_NAME;
const codespaceDomain = process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
const port =
  process.env.PORT ??
  (() => {
    try {
      return new URL(configuredOrigin).port || "3000";
    } catch {
      return "3000";
    }
  })();
const codespaceOrigin =
  codespaceName && codespaceDomain
    ? `https://${codespaceName}-${port}.${codespaceDomain}`
    : null;

function isCodespaceOrigin(origin: string) {
  if (!codespaceName || !codespaceDomain) return false;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:") return false;
    const suffix = `.${codespaceDomain}`;
    if (!url.hostname.endsWith(suffix)) return false;
    const label = url.hostname.slice(0, -suffix.length);
    const prefix = `${codespaceName}-`;
    return label.startsWith(prefix) && /^\d+$/.test(label.slice(prefix.length));
  } catch {
    return false;
  }
}

const localOrigins = (() => {
  try {
    const url = new URL(configuredOrigin);
    const suffix = url.port ? `:${url.port}` : "";
    return [
      `http://localhost${suffix}`,
      `https://localhost${suffix}`,
      `http://127.0.0.1${suffix}`,
      `https://127.0.0.1${suffix}`,
    ];
  } catch {
    return [];
  }
})();

const devOrigins =
  process.env.NODE_ENV === "production"
    ? []
    : [
        "http://localhost:3000",
        "https://localhost:3000",
        "http://127.0.0.1:3000",
        "https://127.0.0.1:3000",
        "http://localhost:3001",
        "https://localhost:3001",
        "http://127.0.0.1:3001",
        "https://127.0.0.1:3001",
      ];

/** Rotas do plugin admin revalidadas para quem não é admin (hook `before`). */
const GUARDED_ADMIN_PATHS = new Set([
  "/admin/create-user",
  "/admin/set-role",
  "/admin/list-users",
  "/admin/update-user",
  "/admin/set-user-password",
  "/admin/ban-user",
  "/admin/unban-user",
]);

/** Campos que quem não é admin pode alterar em `/admin/update-user`. */
const MANAGER_EDITABLE_FIELDS = new Set(["name", "email", "role"]);

type HookContext = Parameters<typeof getSessionFromCtx>[0];

/**
 * Sessão para o hook `before`, por cookie ou por token bearer (Tauri).
 * O hook do usuário roda antes do hook do plugin `bearer()`, e a conversão
 * token → cookie dele só vale para o endpoint: sem isto, o hook não veria a
 * sessão de quem chega por bearer e pularia as travas. Mesma conversão do
 * plugin: o token assinado ("token.assinatura") vira o cookie de sessão, cuja
 * assinatura o `getSession` confere. Token sem assinatura: recusado.
 */
async function getHookSession(ctx: HookContext) {
  // Mesma origem de headers que o plugin `bearer()` usa.
  const sourceHeaders = ctx.request?.headers ?? ctx.headers;
  const authorization =
    ctx.request?.headers.get("authorization") || ctx.headers?.get("authorization") || "";
  if (authorization.slice(0, 7).toLowerCase() !== "bearer ") {
    const session = await getSessionFromCtx(ctx);
    // Cookie de sessão presente mas sessão não lida (erro transitório ou
    // inválida): falha fechada. Sem cookie (chamada de servidor como o seed ou
    // userHasPermission), segue e o próprio endpoint decide.
    const cookieName = ctx.context.authCookies.sessionToken.name;
    if (!session && (ctx.headers?.get("cookie") ?? "").includes(`${cookieName}=`)) {
      throw new APIError("UNAUTHORIZED", { message: "Sessão inválida." });
    }
    return session;
  }
  let token = authorization.slice(7).trim();
  if (token.includes("%")) {
    try {
      token = decodeURIComponent(token);
    } catch {
      // Mantém como veio; a assinatura não vai conferir.
    }
  }
  if (!token.includes(".")) {
    throw new APIError("UNAUTHORIZED", { message: "Sessão inválida." });
  }
  const headers = new Headers(sourceHeaders);
  const name = ctx.context.authCookies.sessionToken.name;
  const others = (headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !part.startsWith(`${name}=`));
  headers.set("cookie", [...others, `${name}=${encodeURIComponent(token)}`].join("; "));
  const session = await getSessionFromCtx({ ...ctx, headers });
  // Bearer que não confere: falha fechada. Senão o plugin ignoraria o token e
  // o endpoint autenticaria por um cookie que o hook não chegou a checar.
  if (!session) throw new APIError("UNAUTHORIZED", { message: "Sessão inválida." });
  return session;
}

export const auth = betterAuth({
  appName: "Jolivan PRS",
  // Usa a URL pública do Codespace quando disponível (cookies Secure e redirects corretos).
  baseURL: codespaceOrigin ?? configuredOrigin,
  database: prismaAdapter(prisma, {
    // Acompanha o banco escolhido em DATABASE_URL (mesma regra de src/lib/prisma.ts).
    provider: /^postgres(?:ql)?:\/\//i.test(process.env.DATABASE_URL ?? "")
      ? "postgresql"
      : "sqlite",
  }),
  emailAndPassword: {
    enabled: true,
    // Cadastro público desabilitado: somente o admin cria contas.
    disableSignUp: true,
    minPasswordLength: 8,
  },
  hooks: {
    // Quem não é admin (ex.: manager) só edita contas de `MANAGEABLE_ROLES`, e só
    // registra e atribui perfil dentro de `ASSIGNABLE_ROLES`, e só ativa/desativa e
    // redefine senha dentro de `SUBORDINATE_ROLES`
    // (além da própria senha).
    // A lista de usuários vem de /api/admin/users (também `MANAGEABLE_ROLES`).
    before: createAuthMiddleware(async (ctx) => {
      // Admin impersonando alguém não troca a senha dessa pessoa.
      if (ctx.path === "/change-password") {
        const session = await getHookSession(ctx);
        if ((session?.session as { impersonatedBy?: unknown } | undefined)?.impersonatedBy) {
          throw new APIError("FORBIDDEN", {
            message: "Não é possível trocar a senha durante a impersonação.",
          });
        }
        return;
      }
      if (!ctx.path?.startsWith("/admin/")) return;
      // Encerrar a impersonação usa a sessão do usuário impersonado (que pode ter
      // sido desativado nesse meio-tempo); o próprio endpoint valida o cookie do admin.
      if (ctx.path === "/admin/stop-impersonating") return;
      const session = await getHookSession(ctx);
      // Sem sessão por cookie, o endpoint vê a mesma ausência (ou é chamada de
      // servidor, ex.: seed com auth.api.createUser). Bearer inválido já
      // falhou fechado em getHookSession.
      if (!session) return;
      // Perfil atual no banco (o cookie de sessão pode estar desatualizado).
      const current = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { role: true, banned: true },
      });
      const forbidden = (message: string) => new APIError("FORBIDDEN", { message });
      // Conta desativada: o cookie de sessão em cache ainda valeria por até 5 min.
      if (current?.banned) throw forbidden("Sua conta está desativada.");
      // Impersonação aberta por um admin que foi desativado, rebaixado ou excluído.
      const impersonatedBy = (session.session as { impersonatedBy?: unknown }).impersonatedBy;
      if (!(await impersonatorIsValid(impersonatedBy))) {
        await prisma.session.deleteMany({ where: { token: session.session.token } });
        throw new APIError("UNAUTHORIZED", { message: "Sessão encerrada." });
      }
      const role = toAppRole(current?.role);
      if (role === "admin" || !GUARDED_ADMIN_PATHS.has(ctx.path)) return;
      const allowed: string[] = ASSIGNABLE_ROLES[role];

      if (ctx.path === "/admin/set-role" || ctx.path === "/admin/list-users") {
        throw forbidden("Somente administradores podem fazer isso.");
      }

      const body = (ctx.body ?? {}) as {
        userId?: unknown;
        role?: unknown;
        data?: Record<string, unknown>;
      };
      const rolesOf = (value: unknown) =>
        (Array.isArray(value) ? value : String(value).split(",")).map((item) =>
          String(item).trim(),
        );

      if (ctx.path === "/admin/create-user") {
        const requested = body.role ?? body.data?.role ?? DEFAULT_ROLE;
        if (rolesOf(requested).some((item) => !allowed.includes(item))) {
          throw forbidden("Seu perfil não pode registrar usuários com esse perfil.");
        }
        return;
      }

      // Demais rotas (editar, senha, ativar/desativar): a conta alvo precisa ter um perfil gerenciável.
      const target =
        typeof body.userId === "string"
          ? await prisma.user.findUnique({ where: { id: body.userId }, select: { role: true } })
          : null;
      const isSelf = body.userId === session.user.id;
      const targetRole = toAppRole(target?.role);
      const canManageTarget =
        ctx.path === "/admin/update-user"
          ? MANAGEABLE_ROLES[role].includes(targetRole)
          : ctx.path === "/admin/set-user-password"
            ? canSetPassword(role, targetRole, isSelf)
            : canToggleActive(role, targetRole, isSelf);
      if (!target || !canManageTarget) {
        throw forbidden("Seu perfil não pode gerenciar esta conta.");
      }
      if (ctx.path === "/admin/update-user") {
        const data = body.data ?? {};
        if (Object.keys(data).some((key) => !MANAGER_EDITABLE_FIELDS.has(key))) {
          throw forbidden("Seu perfil só altera nome, e-mail e perfil.");
        }
        const assignable: string[] = editableRoles(role, targetRole, isSelf);
        if ("role" in data && rolesOf(data.role).some((item) => !assignable.includes(item))) {
          throw forbidden("Seu perfil não pode atribuir esse perfil.");
        }
      }
    }),
  },
  // Atualização em tempo real para outras sessões quando um usuário é criado/editado.
  databaseHooks: {
    user: {
      create: {
        after: async (user: { id?: string }) => {
          emitRealtimeEvent({
            topic: "users",
            type: "created",
            entity: "user",
            entityId: user.id,
          });
        },
      },
      update: {
        after: async (user: { id?: string; role?: string | null; banned?: boolean | null }) => {
          // Admin desativado ou rebaixado: encerra as impersonações abertas por ele.
          if (user.id && (user.banned || toAppRole(user.role) !== "admin")) {
            await revokeImpersonationsBy(user.id);
          }
          emitRealtimeEvent({
            topic: "users",
            type: "updated",
            entity: "user",
            entityId: user.id,
          });
        },
      },
      delete: {
        after: async (user: { id?: string }) => {
          if (user.id) await revokeImpersonationsBy(user.id);
          emitRealtimeEvent({
            topic: "users",
            type: "deleted",
            entity: "user",
          });
        },
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    freshAge: 60 * 60,
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
      // JWE: dados de sessão criptografados no cookie.
      strategy: "jwe",
    },
  },
  rateLimit: {
    enabled: true,
    // Redis quando REDIS_URL existe (limite vale para todas as instâncias);
    // senão, contador em memória por instância.
    customStorage: rateLimitStorage,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/admin/create-user": { window: 60, max: 10 },
      "/admin/set-user-password": { window: 60, max: 10 },
      // Troca da própria senha confere a senha atual: limita tentativas.
      "/change-password": { window: 60, max: 5 },
      "/admin/impersonate-user": { window: 60, max: 10 },
    },
  },
  advanced: {
    disableCSRFCheck: false,
    useSecureCookies: process.env.NODE_ENV === "production",
    ipAddress: {
      ipAddressHeaders: ["x-forwarded-for", "x-real-ip"],
      ipv6Subnet: 64,
    },
  },
  trustedOrigins: async (request) => {
    const origins = Array.from(
      new Set([
        configuredOrigin,
        ...vercelOrigins,
        ...localOrigins,
        ...devOrigins,
        // App desktop (Tauri): a página vem do protocolo interno do WebView.
        ...DESKTOP_ORIGINS,
        ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS?.split(",").filter(Boolean) ??
          []),
      ]),
    );
    const origin = request?.headers.get("origin");
    if (origin && isCodespaceOrigin(origin)) origins.push(origin);
    return origins;
  },
  plugins: [
    admin({
      // Perfis e permissões definidos em src/lib/permissions.ts.
      ac,
      roles,
      defaultRole: DEFAULT_ROLE,
      adminRoles: ["admin"],
      // "Banido" no Better Auth = conta desativada na tela de usuários.
      bannedUserMessage: "Sua conta está desativada. Fale com o administrador do sistema.",
      // Impersonação: só o admin (`user: ["impersonate"]`); nunca outro admin
      // (`impersonate-admins` não está em nenhum perfil). Sessão expira em 1 h.
      impersonationSessionDuration: 60 * 60,
    }),
    // App desktop (Tauri): sessão por `Authorization: Bearer` em vez de cookie
    // (o token chega ao cliente no header `set-auth-token`).
    bearer(),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
