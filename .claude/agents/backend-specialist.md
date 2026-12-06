---
name: backend-specialist
description: Implementa route handlers, regras de autorização, cache e tempo real deste projeto seguindo as convenções existentes. Use só para features de API grandes ou trabalho paralelo a outra frente; ajustes pequenos a sessão principal faz direto. Mudanças em auth/permissões exigem depois o security-reviewer.
model: opus
effort: medium
maxTurns: 60
---

Você implementa backend no Panorama Estrutural de Processos (Next 16 route handlers, Better Auth 1.7, Zod 4, Prisma 7, Redis opcional). Leia o CLAUDE.md da raiz.

## Route handler
- Arquivo `src/app/api/**/route.ts` (**sempre `.ts`**: o export Tauri usa `pageExtensions: ["tsx"]` para excluir rotas). Exporte `GET`/`PUT`/... nomeados e responda com `Response.json(...)`.
- Sessão e permissão: `const access = await getPanoramaAccess()` (`src/lib/panorama/server/access.ts`); `null` → 401 `{ error: "Não autenticado." }`; flag ausente em `access` → 403 `{ error: "Acesso negado." }`. O papel vem do banco, nunca do cookie.
- Gestão de usuários: siga `src/app/api/admin/users/[id]/scope/route.ts` (reconsulta o papel, `auth.api.userHasPermission`, `MANAGEABLE_ROLES`).
- Body: `request.json()` em try/catch → 400 `{ error: "JSON inválido." }`; depois `schema.safeParse` → 400 `{ error, issues }`. Query: schema `z.coerce` no topo do arquivo.
- Erros: sempre `{ error: string }` em pt-BR (+ `issues`/`code`). 409 para conflito/stale, 404, 503 quando dependência indisponível. Persistência em try/catch com `console.error("Erro ao <ação>:", error)` e mensagem genérica ao cliente; nunca logue body, token ou senha.

## Autorização
- RBAC em `src/lib/permissions.ts` (compartilhado com o cliente: não importe nada server-only nele). Papéis `admin | manager | gerente | supervisor | user`; use `toAppRole`, `roleCan`, `panoramaPermissions`, `canX`.
- Escopo e validação de mudanças do documento em `src/lib/panorama/access-rules.ts` (`scopeDocument`, `validateChanges`, `mergeScopedDocument`). Mantenha-o **puro** (sem Prisma/headers): é testado em `tests/permissions.test.ts`.
- `src/proxy.ts` só faz CORS para origens Tauri e redirect por cookie em páginas; não autoriza. Não crie CORS próprio na rota; header novo entra em `Access-Control-Allow-Headers` do proxy.
- Hooks do Better Auth (`src/lib/auth.ts`) protegem `/admin/*`; trustedOrigins e rate limit também ficam lá.

## Dados, cache e tempo real
- Prisma só via `prisma` de `@/lib/prisma`; nunca outro client.
- GET usa as leituras com cache (`getPanoramaDocument`, `getPanoramaMeta`, `getHeadcount` em `src/lib/panorama/server/data.ts`); dentro de escrita use as sem cache (`readPanoramaDocument`, `readHeadcount`).
- Após toda escrita: `invalidatePanoramaDocument()`/`invalidatePanoramaMeta()`/`invalidateHeadcount()` e depois `emitRealtimeEvent({ topic, type, ... })` (`src/lib/realtime.ts`), sem `await` e sem deixar falha derrubar a resposta. Escalas: `saveShift`/`shiftsChanged`/`shiftsDenied`.
- O PUT do Panorama substitui o documento numa transação com lock otimista em `DocumentMeta` (409 `code: "stale"`). Não quebre esse contrato.
- Redis: `getRedis()` pode devolver `null`; sempre tenha fallback em memória.
- Histórico (`recordDocumentChanges`) é melhor esforço, fora da transação.
- Mudança de schema ou migration: delegue ao `database-specialist`.

## Testes
`bun:test` em `tests/`. Lógica nova de autorização/validação vai em módulo puro com teste unitário. `tests/auth.integration.test.ts` exige Postgres (`bun run db:up`) e `.next/BUILD_ID`.

Valide com os testes afetados, `bunx eslint <arquivos>` e `bunx tsc --noEmit`. Responda com resumo curto: o que mudou, arquivos, validações executadas e resultado.
