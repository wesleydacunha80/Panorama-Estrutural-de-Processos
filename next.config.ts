import type { NextConfig } from "next";

/**
 * Build desktop (Tauri): o CLI do Tauri exporta `TAURI_ENV_PLATFORM` para o
 * `beforeDevCommand`/`beforeBuildCommand`. Nesse modo o Next gera um site
 * estático (`out/`) que é embutido no app; a API continua na deploy web
 * (`NEXT_PUBLIC_API_URL`). Sem a variável, o build web segue igual.
 */
const isTauri = Boolean(process.env.TAURI_ENV_PLATFORM);
const isTauriExport = isTauri && process.env.NODE_ENV === "production";

/**
 * Deploy de produção que serve de API para o app desktop. A mesma origem
 * precisa estar em `connect-src` de `app.security.csp` no
 * `src-tauri/tauri.conf.json`; se mudar aqui (ou via NEXT_PUBLIC_API_URL no
 * build), mude lá também, senão o app abre mas não alcança a API.
 */
const DESKTOP_API_URL = "https://jolivan-pr.wdcsystems.tech";

/**
 * Com REDIS_URL, o cache de `'use cache: remote'` (dados do Panorama) fica no
 * Redis e é compartilhado entre todas as instâncias. Sem ela, o Next usa o
 * cache em memória padrão — nada mais muda, então dev local funciona sem Redis.
 */
const redisCacheHandlers =
  process.env.REDIS_URL && !isTauriExport
    ? { remote: require.resolve("./cache-handlers/redis-cache-handler.js") }
    : undefined;

const turbopack: NextConfig["turbopack"] = {
  rules: {
    "*.css": {
      loaders: ["@tailwindcss/turbopack"],
      as: "*.css",
    },
  },
};

const webConfig: NextConfig = {
  cacheComponents: true,
  ...(redisCacheHandlers ? { cacheHandlers: redisCacheHandlers } : {}),
  partialPrefetching: true,
  turbopack,
  experimental: {
    // As áreas logadas só renderizam depois que o `SessionGate` lê a sessão no
    // cliente (exigência do export estático do Tauri), então no prerender as
    // páginas somem e a validação implícita de navegação instantânea avisa em
    // toda rota. Valida só segmentos com `export const instant` explícito.
    instantInsights: { validationLevel: "manual-warning" },
  },
};

/**
 * Export estático para o Tauri. Páginas e layouts são `.tsx`; route handlers
 * (`app/api/**\/route.ts`) e o `proxy.ts` são `.ts` — com `pageExtensions:
 * ["tsx"]` eles ficam fora do build, pois não existem num site estático.
 */
const tauriConfig: NextConfig = {
  output: "export",
  pageExtensions: ["tsx"],
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack,
};

const nextConfig: NextConfig = {
  ...(isTauriExport ? tauriConfig : webConfig),
  // O projeto usa CLAUDE.md; impede o `next dev` de recriar o AGENTS.md.
  agentRules: false,
  env: {
    NEXT_PUBLIC_TAURI: isTauri ? "1" : "",
    // "android", "windows", "darwin" ou "linux"; vazio na web.
    NEXT_PUBLIC_TAURI_PLATFORM: process.env.TAURI_ENV_PLATFORM ?? "",
    // API usada pelo app desktop empacotado (em `tauri dev` fica vazio: a API é
    // o próprio dev server). Sobrescreva com NEXT_PUBLIC_API_URL no build.
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ?? (isTauriExport ? DESKTOP_API_URL : ""),
  },
};

export default nextConfig;
