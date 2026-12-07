/**
 * Worker de failover do Jolivan PRS.
 *
 *   jolivan-pr.wdcsystems.tech → Worker → origem 1 (ex.: Netlify)
 *                                       ↘ origem 2 (ex.: Render)
 *                                       ↘ origem N ...
 *
 * - ORIGINS: lista em ordem de prioridade, separada por vírgula. Use os
 *   endereços padrão das hospedagens (não o domínio público).
 * - Proxy reverso: o navegador fica no domínio público; cookies, headers e
 *   streaming (SSE) passam direto, sem bufferizar.
 * - Circuit breaker por origem, guardado em KV (FAILOVER_STATE). A requisição
 *   vai para a primeira origem com o circuito fechado.
 * - Abre quando a origem falha (conexão, timeout ou status de indisponibilidade)
 *   ou quando o cron não recebe o marcador de /api/health.
 * - Fecha só pelo cron, quando a origem volta a responder o marcador. Assim o
 *   tráfego retorna sozinho para a origem de maior prioridade.
 * - Economia de banda: o cron só verifica (com HEAD, sem corpo) as origens que
 *   estão fora, mais as listadas em KEEP_WARM; com tudo saudável, não faz
 *   nenhuma requisição. Os arquivos de /_next/static/ (imutáveis, com hash no
 *   nome) ficam em cache na borda da Cloudflare e não voltam às origens.
 * - GET/HEAD/OPTIONS que falham são repetidos na próxima origem na hora;
 *   POST/PUT/PATCH/DELETE não (podem já ter sido executados). Depois que o
 *   circuito abre, as próximas requisições, inclusive POST, vão para a seguinte.
 * - Se todas estiverem marcadas como fora, tenta mesmo assim, em ordem.
 * - Reservas que dormem (Render gratuito, ~1 min para acordar): quando uma
 *   origem cai, o Worker acorda na hora as de prioridade menor (HEAD em
 *   /api/health, sem esperar a resposta). Enquanto houver origem fora, o cron
 *   continua acordando as reservas a cada execução, para não dormirem no meio
 *   da queda. Com tudo saudável, não gasta nada.
 *
 * Variáveis: ORIGINS (ou PRIMARY_ORIGIN + BACKUP_ORIGIN),
 *            ORIGIN_TIMEOUT_MS (opcional, padrão 10000; não vale para a última),
 *            COLD_START_ORIGINS (opcional: origens que dormem, como o Render
 *            gratuito; usam COLD_START_TIMEOUT_MS, padrão 90000, para dar tempo
 *            de acordarem sem precisar ser a última da lista),
 *            KEEP_WARM (opcional: origens pingadas em toda execução do cron,
 *            para não dormirem e para detectar queda antes de um usuário).
 * Binding KV: FAILOVER_STATE.
 */

export const STATE_KEY = "origins-down";
export const HEALTH_MARKER = "jolivan-health-v1";
const HEALTH_PATH = "/api/health";
const STATIC_PREFIX = "/_next/static/";
const STATIC_CACHE_CONTROL = "public, max-age=31536000, immutable";

// Só status de indisponibilidade da plataforma. Ficam de fora:
// - 429: o rate limit do próprio app (Better Auth) responde 429 e abriria o
//   circuito para todos por causa de um usuário;
// - 500: erro de aplicação, que se repetiria igual nas outras (mesmo código e banco).
// 402 é o "limite de uso excedido" da Netlify.
const FAILED_STATUSES = new Set([402, 502, 503, 504, 521, 522, 523, 524, 525, 526, 530]);

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// O estado expira sozinho se o cron parar; o cron renova enquanto houver origem
// fora. Renovar só quando faltar pouco poupa escritas no KV (limite gratuito:
// 1.000/dia).
const STATE_TTL_SECONDS = 900;
const STATE_REFRESH_AFTER_MS = 5 * 60 * 1000;

// Cache por isolate do estado lido do KV: evita uma leitura de KV por requisição
// e uma escrita por requisição com falha durante uma queda.
const LOCAL_CACHE_MS = 15_000;

/** @type {{ down: Record<string, { reason: string, since: number }>, checkedAt: number }} */
let localState = { down: {}, checkedAt: 0 };

function parseOrigin(value) {
  const url = new URL(value.trim());
  if (url.protocol !== "https:") throw new Error(`Origem precisa usar HTTPS: ${value}`);
  return url.origin;
}

export function getOrigins(env) {
  const raw = env.ORIGINS
    ? String(env.ORIGINS).split(",")
    : [env.PRIMARY_ORIGIN, env.BACKUP_ORIGIN];
  const origins = [...new Set(raw.filter((v) => v && String(v).trim()).map(parseOrigin))];
  if (origins.length === 0) throw new Error("Configure ORIGINS (lista separada por vírgula)");
  return origins;
}

function emptyState() {
  return { down: {}, writtenAt: 0 };
}

async function readState(env, cacheTtl) {
  const raw = await env.FAILOVER_STATE.get(STATE_KEY, cacheTtl ? { cacheTtl } : undefined);
  if (!raw) return emptyState();
  try {
    const parsed = JSON.parse(raw);
    return { down: parsed.down ?? {}, writtenAt: Number(parsed.writtenAt) || 0 };
  } catch {
    return emptyState();
  }
}

async function writeState(env, down) {
  if (Object.keys(down).length === 0) {
    await env.FAILOVER_STATE.delete(STATE_KEY);
  } else {
    await env.FAILOVER_STATE.put(STATE_KEY, JSON.stringify({ down, writtenAt: Date.now() }), {
      expirationTtl: STATE_TTL_SECONDS,
    });
  }
  localState = { down, checkedAt: Date.now() };
}

async function getDown(env) {
  if (Date.now() - localState.checkedAt < LOCAL_CACHE_MS) return localState.down;
  try {
    const state = await readState(env, 30);
    localState = { down: state.down, checkedAt: Date.now() };
  } catch (error) {
    console.error("Erro ao consultar o KV:", error);
    // Em erro de KV, mantém o último estado conhecido.
  }
  return localState.down;
}

/**
 * Só dispara a requisição para a origem acordar: o resultado não importa e não
 * mexe no circuito (uma reserva dormindo não responde em 10 s e seria marcada
 * como fora sem estar). O Render começa a subir assim que a requisição chega,
 * mesmo que ela seja abortada antes.
 */
export const WAKE_TIMEOUT_MS = 25_000;
async function wake(origin) {
  const url = new URL(HEALTH_PATH, origin);
  url.searchParams.set("wake", Date.now().toString());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAKE_TIMEOUT_MS);
  try {
    const response = await fetch(url.toString(), {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
      headers: { "Cache-Control": "no-cache" },
    });
    await response.body?.cancel();
  } catch {
    // Ainda acordando ou fora: o cron verifica depois.
  } finally {
    clearTimeout(timer);
  }
}

/** Origens de prioridade menor que a mais prioritária entre as que estão fora. */
function standbyOrigins(origins, down) {
  const first = origins.findIndex((o) => down[o]);
  if (first === -1) return [];
  return origins.slice(first + 1).filter((o) => !down[o]);
}

function openCircuit(env, ctx, origin, reason) {
  if (localState.down[origin]) return; // já registrado neste isolate
  localState.down = { ...localState.down, [origin]: { reason, since: Date.now() } };
  console.warn(`${origin} indisponível (${reason}). Usando a próxima origem.`);
  // Acorda as reservas abaixo desta já agora, antes de precisarem delas.
  const origins = getOrigins(env);
  const backups = origins.slice(origins.indexOf(origin) + 1).filter((o) => !localState.down[o]);
  if (backups.length > 0) ctx.waitUntil(Promise.all(backups.map(wake)));
  ctx.waitUntil(
    (async () => {
      // Lê sem cache e mescla, para não apagar o que outros isolates gravaram.
      const current = await readState(env);
      if (current.down[origin]) return;
      await writeState(env, { ...current.down, [origin]: { reason, since: Date.now() } });
    })().catch((error) => console.error("Erro ao gravar o circuit breaker:", error)),
  );
}

async function sendToOrigin(request, origin, timeoutMs) {
  const publicUrl = new URL(request.url);
  const target = new URL(publicUrl.pathname + publicUrl.search, origin);

  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Host", publicUrl.host);
  headers.set("X-Forwarded-Proto", "https");
  headers.set("X-Forwarded-Port", "443");
  // IP real do cliente, sem aceitar valor enviado por ele (rate limit por IP).
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) {
    headers.set("X-Forwarded-For", clientIp);
    headers.set("X-Real-IP", clientIp);
  }
  headers.delete("Host");
  headers.delete("Connection");
  headers.delete("Transfer-Encoding");

  const init = { method: request.method, headers, redirect: "manual" };
  if (!SAFE_METHODS.has(request.method) && request.body) init.body = request.body;

  if (!timeoutMs) return fetch(target.toString(), init);

  // O timeout vale só até os headers chegarem: não corta SSE nem downloads.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  try {
    return await fetch(target.toString(), { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function relayResponse(response, origin, publicHost, servedBy) {
  const headers = new Headers(response.headers);

  // Redirects absolutos para o host interno voltam para o domínio público.
  const location = headers.get("Location");
  if (location) {
    try {
      const redirectUrl = new URL(location, origin);
      if (redirectUrl.host === new URL(origin).host) {
        redirectUrl.protocol = "https:";
        redirectUrl.host = publicHost;
        headers.set("Location", redirectUrl.toString());
      }
    } catch {
      // Location inválido ou externo: mantém.
    }
  }
  headers.set("X-Served-By", servedBy);

  // O body segue como stream (SSE incluso), sem bufferizar.
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function unavailable() {
  return new Response("Serviço temporariamente indisponível. Tente novamente.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "10",
      "X-Served-By": "failover-error",
    },
  });
}

async function handleFetch(request, env, ctx) {
  const origins = getOrigins(env);
  const publicHost = new URL(request.url).host;
  const safe = SAFE_METHODS.has(request.method);
  const timeoutMs = Number(env.ORIGIN_TIMEOUT_MS ?? env.PRIMARY_TIMEOUT_MS) || 10_000;
  const coldStart = new Set(parseList(env.COLD_START_ORIGINS));
  const coldStartTimeoutMs = Number(env.COLD_START_TIMEOUT_MS) || 90_000;

  // Estáticos com hash no nome: servidos do cache da borda quando possível.
  const cacheKey =
    request.method === "GET" &&
    new URL(request.url).pathname.startsWith(STATIC_PREFIX) &&
    typeof caches !== "undefined"
      ? new Request(request.url, { method: "GET" })
      : null;
  if (cacheKey) {
    const cached = await caches.default.match(cacheKey);
    if (cached) return cached;
  }

  const down = await getDown(env);
  const available = origins.filter((o) => !down[o]);
  // Todas marcadas como fora: tenta mesmo assim, em ordem.
  const candidates = available.length > 0 ? available : origins;

  for (let i = 0; i < candidates.length; i++) {
    const origin = candidates[i];
    const isLast = i === candidates.length - 1;
    const label = `origin-${origins.indexOf(origin) + 1}`;

    let response;
    try {
      // A última não tem timeout. As que dormem (Render gratuito, ~1 min para
      // acordar) têm um timeout maior; se estiverem suspensas respondem 503 na
      // hora e a requisição segue para a próxima.
      const limit = isLast ? 0 : coldStart.has(origin) ? coldStartTimeoutMs : timeoutMs;
      response = await sendToOrigin(request, origin, limit);
    } catch (error) {
      console.error(`Falha em ${origin}:`, error);
      openCircuit(env, ctx, origin, "connection");
      // POST etc. não são repetidos: a origem pode ter executado antes de cair.
      if (safe && !isLast) continue;
      return unavailable();
    }

    if (FAILED_STATUSES.has(response.status)) {
      openCircuit(env, ctx, origin, `status-${response.status}`);
      if (safe && !isLast) {
        await response.body?.cancel();
        continue;
      }
    }

    const relayed = relayResponse(response, origin, publicHost, label);
    if (cacheKey && relayed.status === 200) {
      const copy = relayed.clone();
      const headers = new Headers(copy.headers);
      headers.set("Cache-Control", STATIC_CACHE_CONTROL);
      headers.set("X-Served-By", "edge-cache");
      headers.delete("Set-Cookie");
      ctx.waitUntil(
        caches.default
          .put(cacheKey, new Response(copy.body, { status: 200, headers }))
          .catch((error) => console.error("Erro ao gravar no cache:", error)),
      );
    }
    return relayed;
  }

  return unavailable();
}

async function probe(origin) {
  const healthUrl = new URL(HEALTH_PATH, origin);
  healthUrl.searchParams.set("probe", Date.now().toString());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    // HEAD: só headers, sem corpo. O marcador vem em X-Health.
    const response = await fetch(healthUrl.toString(), {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
      headers: { "Cache-Control": "no-cache" },
    });
    return response.ok && response.headers.get("X-Health") === HEALTH_MARKER;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function parseList(value) {
  if (!value) return [];
  return String(value)
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
    .map(parseOrigin);
}

/**
 * Verifica só o necessário: as origens marcadas como fora (para detectar a
 * volta) e as de KEEP_WARM. Com tudo saudável e KEEP_WARM vazio, não gasta rede.
 */
async function handleScheduled(env) {
  const origins = getOrigins(env);
  const known = new Set(origins);

  try {
    const current = await readState(env);
    const keepWarm = parseList(env.KEEP_WARM).filter((o) => known.has(o));
    const toProbe = [...new Set([...Object.keys(current.down), ...keepWarm])].filter((o) =>
      known.has(o),
    );
    // Durante uma queda, mantém acordadas as reservas que não são verificadas.
    const toWake = standbyOrigins(origins, current.down).filter((o) => !toProbe.includes(o));
    const waking = Promise.all(toWake.map(wake));

    const results = await Promise.all(
      toProbe.map(async (o) => {
        // Origem saudável que falha: confirma com uma segunda tentativa antes
        // de abrir o circuito. Origem já fora: uma tentativa basta.
        const ok = (await probe(o)) || (!current.down[o] && (await probe(o)));
        return [o, ok];
      }),
    );

    // Parte do estado atual, sem as origens que saíram de ORIGINS.
    const next = Object.fromEntries(
      Object.entries(current.down).filter(([o]) => known.has(o)),
    );
    for (const [origin, healthy] of results) {
      if (healthy) {
        if (next[origin]) console.log(`${origin} recuperada.`);
        delete next[origin];
      } else if (!next[origin]) {
        next[origin] = { reason: "health-check", since: Date.now() };
        console.warn(`${origin} indisponível (health check).`);
      }
    }

    const before = Object.keys(current.down).sort().join(",");
    const after = Object.keys(next).sort().join(",");
    const needsRefresh =
      after !== "" && Date.now() - current.writtenAt > STATE_REFRESH_AFTER_MS;

    if (before !== after || needsRefresh) await writeState(env, next);
    await waking;
  } catch (error) {
    console.error("Erro ao atualizar o estado:", error);
  }
}

const worker = {
  fetch: handleFetch,
  scheduled: (_controller, env) => handleScheduled(env),
};

export default worker;

/** Só para testes. */
export const __test = {
  reset() {
    localState = { down: {}, checkedAt: 0 };
  },
};
