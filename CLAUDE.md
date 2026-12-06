# CLAUDE.md

## Projeto (fonte rápida — não reexplore o que está aqui)

- Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4 + shadcn/ui (`src/components/ui`).
  Next 16 tem APIs diferentes do treinamento: em dúvida, consulte `node_modules/next/dist/docs/` (só a página relevante).
- Better Auth 1.7 (`src/lib/auth.ts`, `src/lib/auth-client.ts`); permissões em `src/lib/permissions.ts` e `src/lib/panorama/access-rules.ts`.
- Prisma 7 + PostgreSQL (adapter `pg`); schema em `prisma/schema.prisma`. Redis opcional (cache/rate limit).
- TanStack Query 5 (provider em `src/app/providers.tsx`), TanStack Table/Virtual (data-grid em `src/components/data-grid`, `src/lib/data-grid-*`).
- Domínio principal: `src/lib/panorama/` (lógica) e `src/components/panorama/` (UI); APIs em `src/app/api/`.
- Desktop/Android via Tauri (`src-tauri/`). Deploy: Render (free) + Prisma Postgres.
- **Alvo principal: computador** (web e Tauri desktop). Mobile/Android é só compatibilidade: precisa funcionar e ser legível, mas o layout é pensado para desktop.
- Gerenciador: **bun**.

## Comandos de validação (do mais barato ao mais caro)

1. `bun test tests/<arquivo>.test.ts` — rode só os testes afetados.
2. `bunx eslint <arquivos alterados>` — não rode o lint no projeto inteiro sem necessidade.
3. `bunx tsc --noEmit` — verificação de tipos (não há script; hoje passa limpo).
4. `bun test tests` — suíte completa; `auth.integration.test.ts` exige Postgres (`bun run db:up`).
5. `bun run build` — só quando a mudança afetar build/rotas/config, ou antes de entrega grande.

## Não leia (custo alto, sem valor)

`node_modules/`, `.next/`, `out/`, `src/generated/`, `backups/`, `references/` (imagens), `bun.lock`, `package-lock.json`.
`DESIGN.md` é um mapa curto do design system; o texto completo fica em `.impeccable/design-full.md` (leia só a seção necessária). `RELATORIO-port-next-para-tauri.md` é longo: só para tarefas de Tauri, por seção.

## Regras

- Código existente é a fonte de verdade; não presuma bibliotecas ou comportamentos.
- Correção localizada > reescrita. Não duplique funcionalidade nem adicione dependência sem justificativa.
- Toda operação sensível valida e autoriza no servidor; nunca confie só no frontend.
- Não exponha segredos em logs. Não leia nem imprima `.env` (bloqueado em `.claude/settings.json`, junto com `push --force`, `reset --hard`, `migrate reset` e `db push`).
- Migrations: nunca destrutivas sem autorização explícita; avalie dependências antes de remover colunas/tabelas.
- Git: preserve alterações não commitadas do usuário. Sem commit, push, `reset --hard`, `clean` ou reescrita de histórico sem pedido.
- Nunca afirme que testou sem ter executado.
- Auth, permissões, sessões e migrations: antes de concluir, rode o agente `security-reviewer`.

## Design

- Criar, polir, criticar ou validar qualquer design: use a skill `impeccable` (subcomandos `polish`, `critique`, `audit`, `layout`, `adapt`...). O `DESIGN.md` é a referência visual; leia só a seção necessária ou use `.claude/skills/impeccable/scripts/impeccable design-lookup <termo>`.
- Depois de mudança visual: `.claude/skills/impeccable/scripts/impeccable detect --json --changed`.

## Eficiência (tokens)

- Tarefas pequenas e médias: faça direto, sem subagentes e sem plano formal.
- Leia trechos (offset/limit, grep) em vez de arquivos inteiros quando souber o que procura.
- Subagentes só para trabalho realmente paralelo ou buscas amplas em muitos arquivos.
- Nunca dois agentes no mesmo arquivo; não delegue a mesma tarefa duas vezes.
- Entrega: resumo curto — o que mudou, arquivos, testes executados e resultado, pendências. Sem repetir o código no texto.

## Agentes e esforço (effort)

Agentes do projeto em `.claude/agents/` (modelo, effort e ferramentas fixados no frontmatter):

| Agente | Quando usar | Config |
| --- | --- | --- |
| `explorer` | localizar arquivos/símbolos/usos, mapear fluxos | haiku · low · leitura |
| `frontend-specialist` | feature de UI grande ou paralela | opus · medium |
| `backend-specialist` | feature de API/autorização grande ou paralela | opus · medium |
| `database-specialist` | qualquer mudança de schema/migration, consulta pesada | opus · high · skills Prisma |
| `security-reviewer` | obrigatório antes de concluir auth, permissões, sessões ou migrations | opus · high · leitura |
| `debugger` | bug ou lentidão sem causa conhecida: reproduz, mede, isola e aponta a causa raiz | opus · high · leitura |
| `escalation` | só depois que a sessão principal e o `debugger` falharem com abordagens diferentes e a causa raiz seguir desconhecida | fable · high · leitura |

- Os especialistas guardam as convenções de cada camada; leia o arquivo do agente quando fizer o trabalho direto.
- Fluxo complexo demais para o `explorer`: chame-o com `model: sonnet` e `effort: medium`.
- Especialista em tarefa com segurança, concorrência ou transações: passe `effort: high`.
- Para o `escalation`, envie problema, arquivos, hipóteses, tentativas, testes e erros; valide o diagnóstico antes de aplicar.
- `xhigh` só depois que `high` falhar na mesma tarefa; `max` e `/code-review ultra` só com pedido explícito do usuário. `/code-review`: `medium` por padrão, `high` para auth, permissões e migrations.
- Sessão principal: ajuste a profundidade à tarefa e decida rápido no trabalho rotineiro. Se a tarefa exigir mais raciocínio (arquitetura, bug sem causa conhecida), recomende ao usuário `/effort high`; em sessões só de tarefas rotineiras, recomende `/effort medium`.
