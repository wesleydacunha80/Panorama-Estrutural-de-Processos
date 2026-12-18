# Panorama-Estrutural-de-Processos

Stack instalada com **Bun**:

- **Next.js 16** (App Router, TypeScript, Tailwind CSS 4)
- **shadcn/ui** (componentes em `src/components/ui`)
- **TanStack Query 5** (provider em `src/app/providers.tsx`; usado no admin para
  listar usuários)
- **Better Auth 1.7** (e-mail/senha, somente admin cria contas) com Prisma
- **Zod 4** (validação dos formulários em `src/lib/validation/auth.ts`)
- **Prisma 7** + PostgreSQL (adapter `pg`)
- **Redis** (opcional) para cache compartilhado e rate limit do login

## Como executar

```bash
bun install
cp .env.example .env    # preencha BETTER_AUTH_SECRET e ADMIN_*
bun run services:up     # sobe PostgreSQL e Redis (docker-compose.yml)
bun run db:deploy       # aplica as migrations
bun run db:seed         # cria o usuário admin
bun run dev
```

Serviços do `docker-compose.yml` (somente desenvolvimento):

| Serviço | Porta | URL no `.env` |
| --- | --- | --- |
| PostgreSQL 17 | 5432 | `postgresql://panorama:panorama@localhost:5432/panorama?schema=public` |
| Redis 7.4 | 6379 | `redis://localhost:6379` |

Os dados do Postgres ficam no volume `postgres-data` e continuam lá depois de
`bun run services:down`. Para começar do zero: `docker compose down -v`.

Abra [http://localhost:3000](http://localhost:3000).

## Variáveis de ambiente (`.env`)

```env
DATABASE_URL="postgresql://panorama:panorama@localhost:5432/panorama?schema=public"
BETTER_AUTH_SECRET="gere-com-openssl-rand-base64-32"
BETTER_AUTH_URL="http://localhost:3000"
ADMIN_EMAIL="admin@panorama.local"
ADMIN_PASSWORD="senha-forte-gerada"
ADMIN_NAME="Administrador"

# Opcional — cache compartilhado e rate limit do login no Redis
REDIS_URL="redis://localhost:6379"
# REDIS_KEY_PREFIX="panorama"       # isola as chaves se o Redis for compartilhado
# CACHE_MAX_TTL_SECONDS="86400"     # teto de vida de uma entrada de cache
```

O `.env` é ignorado pelo Git. Em produção, troque o secret e defina as URLs corretas.

## Banco de dados e autenticação

```bash
bun run db:up           # sobe só o PostgreSQL local (docker-compose.yml)
bun run db:migrate      # cria/aplica migrations em desenvolvimento
bun run db:generate     # gera o Prisma Client em src/generated/prisma
bun run db:studio       # explorar o banco
bun run db:seed         # cria/promove o usuário admin (idempotente)
bun run db:deploy       # aplica migrations pendentes (produção)
bun run auth:generate   # gera/atualiza os modelos do Better Auth no schema
bun run auth:check      # valida o schema contra o Prisma Client
```

### Admin e criação de contas

O cadastro público está desabilitado (`emailAndPassword.disableSignUp`). O seed
`prisma/seed.ts` cria o primeiro usuário com `role: "admin"` usando as variáveis
`ADMIN_*` e `auth.api.createUser`. Executá-lo novamente garante/promove esse
e-mail a admin **e** sincroniza a senha com `ADMIN_PASSWORD` (a senha fica na
tabela `account`, não em `user`). A senha inicial está no `.env`.

Somente um admin autenticado pode gerenciar contas (rotas protegidas no
servidor pelo role `admin`, via `requireAdmin()`):

- `/admin` — tela com a lista de usuários (nome, e-mail, perfil), botão
  **Registrar usuário** e atualização da lista.
- `/admin/novo-usuario` — tela de registro de usuário com perfil, senha inicial
  e, para supervisor/usuário, as áreas e processos liberados.
- API `GET|PUT /api/admin/users/:id/scope` — áreas e processos liberados para o
  usuário (exige permissão `user:update`).
- API `POST /api/auth/admin/create-user` — exige sessão com permissão `user:create`.
- API `POST /api/auth/admin/set-user-password` — exige sessão com permissão
  `user:set-password`.

### Perfis de acesso

Definidos com o controle de acesso do plugin `admin()` do Better Auth
(`createAccessControl`) em `src/lib/permissions.ts`:

| Perfil | Escopo | Pode |
| --- | --- | --- |
| `admin` | tudo | tudo, incluindo usuários e catálogos |
| `manager` | tudo | áreas, processos e plano de ação (o antigo `user`) e, na aba **6. Usuários** (`/user/novo-usuario`), **vê e edita** as contas de managers e dos perfis abaixo (gerente, supervisor e user); **registra, ativa/desativa e redefine a senha** só dos perfis abaixo; troca a própria senha, mas não o próprio perfil |
| `gerente` | tudo | igual ao manager, mas **não altera o prazo** de ações já cadastradas (define ao criar) |
| `supervisor` | áreas e processos liberados no cadastro | ver, criar e editar processos e ações; não gerencia áreas nem altera prazos |
| `user` | áreas e processos liberados no cadastro | ver e editar processos e ações e **criar ações** (plano de ação) nos processos liberados para edição; não cria processos, não exclui, não move de área nem altera prazos de ações já cadastradas |

O manager recebe `user:create`, `user:list`, `user:update`, `user:set-email`,
`user:set-password`, `user:ban` (ativar/desativar) e `user:set-role` (exigido pelo Better Auth para escolher o
perfil). Essas permissões valem para qualquer conta no Better Auth, então o hook
`before` em `src/lib/auth.ts` e as rotas `/api/admin/users*` restringem a conta
alvo a `MANAGEABLE_ROLES.manager` (ver e editar) e os perfis atribuídos, a ativação/desativação e a troca
de senha a `ASSIGNABLE_ROLES.manager` (a própria senha também é permitida); `/admin/list-users` e
`/admin/set-role` ficam só para admin, e na edição ele só altera nome, e-mail e perfil.

O servidor (`/api/panorama`) recorta o documento pelo escopo e recusa (403)
qualquer alteração que o perfil não permite (`src/lib/panorama/access-rules.ts`).
No cadastro, supervisor e user recebem áreas e, opcionalmente, processos
dentro delas; área sem processo marcado libera todos os processos da área.
Cada área/processo liberado tem nível **Editar** ou **Só visualizar** (para
quem não atua diretamente no processo, mas precisa acompanhá-lo). O processo
que um supervisor cria numa área limitada fica liberado para ele. O acesso
não tem relação com o campo **Gestor** do processo.
**Etapas do plano de ação** (tabela `action_step`): cada ação pode ser dividida em
etapas com nome, responsável opcional, prazo limite, conclusão e observações. O prazo fica entre
o início e o prazo limite da ação. Com etapas, o % e a conclusão da ação são
calculados por elas (`src/lib/panorama/steps.ts`). Quem edita a ação cria, renomeia,
conclui e comenta etapas; mudar o prazo ou excluir uma etapa já salva exige
`action:update-due-date` (admin e manager).

**Pessoas** (aba **5. Pessoas**, `/user/demograma`): compara as pessoas de cada
processo, por escala, com o objetivo definido e mostra onde contratar e onde há
excedente (`src/lib/panorama/headcount.ts`). Tabelas `work_shift`,
`process_headcount_target` e `process_headcount`; API `GET/PUT /api/demograma` (um
campo por vez) e `/api/demograma/escalas`. Cada processo mostra só as escalas vinculadas a
ele (linha em `process_headcount`, mesmo com 0 pessoas). Admin, manager e gerente
cadastram e vinculam escalas e definem objetivos; supervisor e user só informam as pessoas dos processos que podem editar.

A migração `user_roles_scope` converte os usuários `user` existentes em `manager`.

Na lista de usuários, o botão **Alterar senha** abre um **dialog** com nova
senha e confirmação. A validação usa `changePasswordSchema` (Zod) e a
alteração é feita pelo plugin `admin()` do Better Auth. O registro de usuário
usa `createUserSchema` (Zod).

O botão **Desativar/Ativar** usa `POST /api/auth/admin/ban-user` e `unban-user`
(campo `user.banned`): encerra as sessões e bloqueia o login, sem apagar dados.
Admin: qualquer conta menos a própria; manager: só os perfis abaixo.

Rotas de autenticação: `/api/auth/[...all]` (ex.: `GET /api/auth/ok`).
Páginas: `/sign-in`, `/admin`, `/admin/novo-usuario`, `/user/dashboard`.
A home usa o hook `useSession` do Better Auth, com fallback para carregamento e
tratamento de erro. A leitura autenticada no servidor usa a DAL com
`React cache` (`getSession`).

### Rotas de proteção

- `/admin/:path*` e `/user/:path*` são redirecionadas para `/sign-in` quando não
  existem cookie de sessão.
- `/admin` valida sessão e permissão no servidor (`requireAdmin`).
- `/user/dashboard` valida sessão no servidor (`requireUser`).
- Layouts não são usados como barreira exclusiva de autenticação; o check deve
  continuar perto da rota/componente que depende da sessão.

## Panorama: dados globais e migração para PostgreSQL

As telas `/user/panorama`, `/user/dashboard`, `/user/plano-de-acao` e
`/user/areas` usam **um único documento compartilhado** por todos os usuários
autenticados — não há mais `localStorage`, seed nem vínculo com `User`. Os dados
ficam em tabelas relacionais (`area`, `process`, `process_dimension`, `action`, `action_step`),
com status, prioridade e dimensões em colunas próprias. A API `GET/PUT
/api/panorama` exige sessão, mas o conteúdo é o mesmo para qualquer usuário.

O banco é PostgreSQL (`provider = "postgresql"` em `prisma/schema.prisma`;
migrations em `prisma/migrations`). Em desenvolvimento use o Postgres do
`docker-compose.yml` (`bun run db:up`); em produção, um Postgres gerenciado.
`src/lib/prisma.ts` escolhe o adaptador pela URL (`@prisma/adapter-pg` para
`postgres://`, `@prisma/adapter-libsql` para `file:`). As migrations antigas em
SQL SQLite ficaram em `prisma/migrations_sqlite_backup`, só como referência.

## Cache com Redis

O Redis é **opcional**. Sem `REDIS_URL` tudo funciona como antes (cache em
memória de cada processo); com ela, o cache passa a ser compartilhado entre todas
as instâncias e sobrevive a reinícios do servidor.

```bash
bun run redis:up        # sobe o Redis local (docker-compose.yml)
# no .env: REDIS_URL="redis://localhost:6379" e reinicie o `bun dev`
bun run cache:clear     # limpa o cache (use --all para zerar também o rate limit)
```

O que vai para o Redis:

| O quê | Onde no código | Como fica atualizado |
| --- | --- | --- |
| Documento do Panorama (`GET /api/panorama`) | `src/lib/panorama/server/data.ts` (`'use cache: remote'`, tag `panorama:document`) | `PUT /api/panorama` expira a tag na hora |
| Catálogo de status/dimensões (`GET /api/panorama/meta`) | mesmo arquivo (tag `panorama:meta`) | `PUT /api/panorama/meta` expira a tag na hora |
| Pessoas (`GET /api/demograma`) | mesmo arquivo (tag `panorama:headcount`) | as escritas em `/api/demograma*` e `PUT /api/panorama` expiram a tag na hora |
| Rate limit do login e do admin | `src/lib/rate-limit-storage.ts` | contagem atômica `INCR` + `EXPIRE` |

- **Handler do Next:** `cache-handlers/redis-cache-handler.js`, ligado em
  `next.config.ts` (`cacheHandlers.remote`) só quando `REDIS_URL` existe. Ele
  coordena as tags entre instâncias: uma invalidação feita num servidor vale
  para todos.
- **Sessões continuam no banco** (com o `cookieCache` de 5 min do Better Auth);
  o Redis não muda o login de ninguém.
- **Falha do Redis não derruba o app:** leituras viram "cache miss" e vão ao
  banco; o rate limit cai para um contador em memória por instância.
- **Escritas feitas fora do app** (seed, SQL manual, restauração de backup) não
  avisam o cache. Rode `bun run cache:clear` depois delas; de qualquer forma,
  nenhuma entrada vive mais de 1 hora.
- Em produção, configure o Redis com `maxmemory` e `allkeys-lru` (como no
  `docker-compose.yml`): é cache, o banco continua sendo a fonte da verdade.

## Deploy na Vercel

O código já está pronto para a Vercel (o `next build` de produção passa). Falta
só a infraestrutura:

1. **Banco PostgreSQL.** SQLite em arquivo não funciona na Vercel (disco só
   leitura e temporário). Crie um Postgres (Neon ou Supabase pelo Marketplace da
   Vercel) e siga a seção *Panorama: dados globais e migração para PostgreSQL*
   acima para trocar o `provider` e gerar a migration inicial de Postgres.
   O adaptador do Prisma e o do Better Auth seguem a `DATABASE_URL` sozinhos.
2. **Redis (recomendado).** Na Vercel cada acesso pode cair numa instância
   diferente: sem Redis, cada uma tem seu próprio cache e o limite de
   tentativas de login vale por instância. Crie um Redis (Upstash pelo
   Marketplace) e use a URL `rediss://…` em `REDIS_URL`.
3. **Variáveis de ambiente** em *Settings → Environment Variables*, usando o
   `.env.example` como roteiro: `DATABASE_URL`, `BETTER_AUTH_SECRET` (gere um
   novo), `BETTER_AUTH_URL` (domínio de produção), `ADMIN_*` e `REDIS_URL`.
4. **Região:** escolha a mesma região para funções, banco e Redis (ex.:
   São Paulo, `gru1`) para não pagar latência entre continentes.
5. **Primeiro acesso:** rode o seed uma vez contra o banco de produção para
   criar o admin (no terminal local, com a `DATABASE_URL` de produção):

   ```powershell
   $env:DATABASE_URL = "postgresql://..."; bun run db:seed
   ```

O que já está configurado no projeto:

- `postinstall` gera o Prisma Client (ele não fica no Git).
- `vercel-build` (usado pela Vercel no lugar de `build`) roda
  `prisma generate`, `prisma migrate deploy` e `next build`: cada deploy aplica
  as migrations pendentes antes de publicar.
- O login aceita automaticamente as URLs da Vercel (`VERCEL_URL`,
  `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`): funciona em produção e
  em cada deploy de preview sem configurar uma URL por deploy.

## App Android (APK)

O APK usa a mesma base do app desktop (Tauri): o front-end vai embutido e a API é
a deploy web, definida **no momento do build** por `NEXT_PUBLIC_API_URL` (padrão
em `next.config.ts`). Se a deploy mudar de endereço, gere um APK novo.

**Pelo GitHub (recomendado):** *Actions → Android (Tauri) → Run workflow* e baixe
o artefato `panorama-android`.

**Na sua máquina:** Java 21, Android SDK com NDK (`ANDROID_HOME` e `NDK_HOME`) e
Rust com os alvos Android.

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi
bun run android:build --target aarch64 armv7
# src-tauri/gen/android/app/build/outputs/apk/universal/release/
```

### Assinatura

Sem chave própria o APK sai com a chave de debug da máquina: instala, mas só serve
para teste. O Android só atualiza um app se a assinatura for a mesma, então crie a
chave **uma vez** e guarde-a com a senha em local seguro (perdeu, só reinstalando):

```bash
keytool -genkeypair -v -keystore panorama.jks -alias panorama \
  -keyalg RSA -keysize 2048 -validity 10000
```

- **GitHub:** secrets `ANDROID_KEYSTORE_BASE64` (`base64 -w0 panorama.jks`),
  `ANDROID_KEY_ALIAS` e `ANDROID_KEY_PASSWORD`.
- **Local:** `src-tauri/gen/android/keystore.properties` (ignorado pelo Git) com
  `storeFile` (caminho absoluto), `keyAlias` e `password`.

A cada versão nova, aumente `version` em `src-tauri/tauri.conf.json`: dela sai o
`versionCode`, e o Android recusa instalar uma versão menor que a atual.

## App desktop: atualização automática

O app desktop (Windows) procura versão nova ao abrir e a cada 6 h; havendo uma,
mostra um aviso com **Atualizar**, baixa, confere a assinatura e reinicia.

- **Chave de assinatura** (minisign, não é certificado de código). A pública está em
  `plugins.updater.pubkey` do `src-tauri/tauri.conf.json`; a privada foi gerada com
  `bun x tauri signer generate -w ~/.tauri/jolivan-prs.key` e **não vai para o Git**.
  Guarde-a em local seguro: perdeu, os apps instalados não aceitam mais atualização
  (só reinstalando com uma chave nova).
- **GitHub:** secrets `TAURI_SIGNING_PRIVATE_KEY` (conteúdo do arquivo `.key`) e
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (vazio se a chave não tem senha).
- **Publicar uma versão:** aumente `version` em `src-tauri/tauri.conf.json`, faça
  commit e crie a tag `desktop-v<versão>` (ex.: `desktop-v0.2.0`). O workflow
  *Desktop (Tauri)* confere tag × versão, gera os instaladores assinados e publica o
  release com o `latest.json`, que é o que os apps consultam
  (`releases/latest/download/latest.json`). O endpoint e os artefatos do updater só
  entram nesse build; `bun run desktop:build` local continua sem precisar da chave.
- Instalações anteriores ao updater precisam ser atualizadas manualmente uma vez.

## Outros comandos

```bash
bun run build
bun run lint
bun run test      # testes de integração e validação Zod (seed, admin, sessão, CSRF)
```

O cliente Better Auth usa a origem atual da página (`createAuthClient()` sem
`baseURL` fixo), evitando falhas de CORS/`Failed to fetch` quando o app é
aberto em outro host ou porta.

### GitHub Codespaces

Nenhuma configuração extra é necessária: o servidor detecta automaticamente
`CODESPACE_NAME` e `GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN` e confia na URL
encaminhada `https://<codespace>-<porta>.<domínio>` (por exemplo
`https://meu-codespace-3000.app.github.dev`). O `baseURL` do Better Auth passa
a ser essa URL pública, por isso os cookies são emitidos com `Secure`.
`localhost`/`127.0.0.1` continuam funcionando para acesso local, tanto em
`http://` quanto em `https://` (ex.: `https://localhost:3000`, usado pelo
port-forward do Codespace).
