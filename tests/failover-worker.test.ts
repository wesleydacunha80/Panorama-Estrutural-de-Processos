import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import worker, {
  __test,
  getOrigins,
  HEALTH_MARKER,
  STATE_KEY,
} from "../cloudflare/failover-worker/src/index.js";

const A = "https://site.netlify.app";
const B = "https://app.onrender.com";
const C = "https://terceira.example.com";
const PUBLIC = "https://jolivan-pr.wdcsystems.tech";

function makeKV() {
  const store = new Map<string, string>();
  return {
    store,
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string) => {
      store.set(k, v);
    },
    delete: async (k: string) => {
      store.delete(k);
    },
  };
}

let kv: ReturnType<typeof makeKV>;
let env: Record<string, unknown>;
let calls: { url: string; init: RequestInit }[] = [];
let pending: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) };
const realFetch = globalThis.fetch;

const downSet = () =>
  Object.keys(JSON.parse(kv.store.get(STATE_KEY) ?? '{"down":{}}').down).sort();
const setDown = (origins: string[], writtenAt = Date.now()) =>
  kv.store.set(
    STATE_KEY,
    JSON.stringify({
      down: Object.fromEntries(origins.map((o) => [o, { reason: "x", since: 1 }])),
      writtenAt,
    }),
  );

// Requisições só para acordar reservas (HEAD em /api/health?wake=...).
const isWake = (c: { url: string }) => new URL(c.url).searchParams.has("wake");
const proxied = () => calls.filter((c) => !isWake(c));
const woken = () => [...new Set(calls.filter(isWake).map((c) => new URL(c.url).origin))].sort();

function stubFetch(handler: (url: string, init: RequestInit) => Promise<Response>) {
  globalThis.fetch = mock(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
}

const req = (method = "GET", body?: string) =>
  new Request(`${PUBLIC}/painel?x=1`, {
    method,
    body,
    headers: { "CF-Connecting-IP": "203.0.113.7", "X-Forwarded-For": "1.1.1.1" },
  });

async function run(request: Request) {
  const res = await worker.fetch(request, env, ctx);
  await Promise.all(pending);
  return res;
}

beforeEach(() => {
  calls = [];
  pending = [];
  kv = makeKV();
  env = { ORIGINS: `${A}, ${B}, ${C}`, FAILOVER_STATE: kv, ORIGIN_TIMEOUT_MS: "50" };
  __test.reset();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("configuração", () => {
  test("ORIGINS em ordem; PRIMARY/BACKUP como alternativa; exige https", () => {
    expect(getOrigins(env)).toEqual([A, B, C]);
    expect(getOrigins({ PRIMARY_ORIGIN: A, BACKUP_ORIGIN: B })).toEqual([A, B]);
    expect(() => getOrigins({ ORIGINS: "http://x.com" })).toThrow();
  });
});

describe("fetch", () => {
  test("primeira origem saudável: proxy com host público e IP real", async () => {
    stubFetch(async () => new Response("ok", { headers: { "Set-Cookie": "a=1; Path=/" } }));
    const res = await run(req());
    expect(res.headers.get("X-Served-By")).toBe("origin-1");
    expect(res.headers.get("Set-Cookie")).toBe("a=1; Path=/");
    expect(calls[0].url).toBe(`${A}/painel?x=1`);
    const h = new Headers(calls[0].init.headers);
    expect(h.get("X-Forwarded-Host")).toBe("jolivan-pr.wdcsystems.tech");
    expect(h.get("X-Forwarded-For")).toBe("203.0.113.7");
    expect(kv.store.size).toBe(0);
  });

  test("GET cai em cascata até a terceira e abre o circuito das duas primeiras", async () => {
    stubFetch(async (url) => {
      if (url.startsWith(A)) return new Response("", { status: 502 });
      if (url.startsWith(B)) throw new Error("connection refused");
      return new Response("terceira");
    });
    const res = await run(req());
    expect(await res.text()).toBe("terceira");
    expect(res.headers.get("X-Served-By")).toBe("origin-3");
    expect(downSet()).toEqual([A, B].sort());
  });

  test("circuito aberto na primeira: POST vai direto para a segunda", async () => {
    setDown([A]);
    stubFetch(async () => new Response("segunda"));
    const res = await run(req("POST", "{}"));
    expect(await res.text()).toBe("segunda");
    expect(calls).toHaveLength(1);
    expect(calls[0].url.startsWith(B)).toBe(true);
  });

  test("POST com falha de conexão não é repetido, mas abre o circuito", async () => {
    stubFetch(async () => {
      throw new Error("connection reset");
    });
    const res = await run(req("POST", "{}"));
    expect(res.status).toBe(503);
    expect(proxied()).toHaveLength(1);
    expect(downSet()).toEqual([A]);
  });

  test("timeout em GET passa para a próxima", async () => {
    stubFetch((url, init) =>
      url.startsWith(A)
        ? new Promise((_, reject) =>
            init.signal?.addEventListener("abort", () => reject(new Error("timeout"))),
          )
        : Promise.resolve(new Response("segunda")),
    );
    expect(await (await run(req())).text()).toBe("segunda");
  });

  test("origem em COLD_START_ORIGINS espera mais antes de passar para a próxima", async () => {
    env.COLD_START_ORIGINS = A;
    env.COLD_START_TIMEOUT_MS = "300";
    stubFetch((url, init) =>
      url.startsWith(A) && !url.includes("wake=")
        ? new Promise((resolve, reject) => {
            const t = setTimeout(() => resolve(new Response("acordou")), 150);
            init.signal?.addEventListener("abort", () => {
              clearTimeout(t);
              reject(new Error("timeout"));
            });
          })
        : Promise.resolve(new Response("segunda")),
    );
    const res = await run(req());
    expect(await res.text()).toBe("acordou");
    expect(downSet()).toEqual([]);
  });

  test("origem dorminhoca suspensa (503) passa direto para a próxima", async () => {
    env.COLD_START_ORIGINS = A;
    stubFetch(async (url) =>
      url.startsWith(A) ? new Response("", { status: 503 }) : new Response("segunda"),
    );
    expect(await (await run(req())).text()).toBe("segunda");
  });

  test("todas marcadas como fora: tenta mesmo assim, em ordem", async () => {
    setDown([A, B, C]);
    stubFetch(async () => new Response("ok"));
    const res = await run(req());
    expect(res.headers.get("X-Served-By")).toBe("origin-1");
  });

  test("429 e 500 do app não abrem o circuito", async () => {
    stubFetch(async () => new Response("", { status: 429 }));
    expect((await run(req())).status).toBe(429);
    stubFetch(async () => new Response("", { status: 500 }));
    __test.reset();
    expect((await run(req())).status).toBe(500);
    expect(kv.store.size).toBe(0);
  });

  test("Location absoluto do host interno volta para o domínio público", async () => {
    stubFetch(async () =>
      new Response(null, { status: 307, headers: { Location: `${A}/sign-in` } }),
    );
    const res = await run(req());
    expect(res.headers.get("Location")).toBe(`${PUBLIC}/sign-in`);
  });

  test("todas fora: 503", async () => {
    stubFetch(async () => {
      throw new Error("down");
    });
    const res = await run(req());
    expect(res.status).toBe(503);
    expect(proxied()).toHaveLength(3);
  });

  test("origem cai: acorda na hora as reservas abaixo dela, com HEAD", async () => {
    stubFetch(async (url) =>
      url.startsWith(A) && !url.includes("wake=")
        ? new Response("", { status: 502 })
        : new Response("ok"),
    );
    const res = await run(req());
    expect(res.headers.get("X-Served-By")).toBe("origin-2");
    expect(woken()).toEqual([B, C].sort());
    expect(calls.filter(isWake).every((c) => c.init.method === "HEAD")).toBe(true);
  });

  test("reserva que não responde ao acordar não abre o circuito", async () => {
    stubFetch(async (url) => {
      if (url.includes("wake=")) throw new Error("dormindo");
      return url.startsWith(A) ? new Response("", { status: 503 }) : new Response("ok");
    });
    await run(req());
    expect(downSet()).toEqual([A]);
  });

  test("origem saudável não acorda ninguém", async () => {
    stubFetch(async () => new Response("ok"));
    await run(req());
    expect(woken()).toEqual([]);
  });
});

describe("cache de estáticos", () => {
  const store = new Map<string, Response>();
  beforeEach(() => {
    store.clear();
    (globalThis as Record<string, unknown>).caches = {
      default: {
        match: async (r: Request) => store.get(r.url)?.clone(),
        put: async (r: Request, res: Response) => {
          store.set(r.url, res);
        },
      },
    };
  });
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).caches;
  });

  const asset = () => new Request(`${PUBLIC}/_next/static/chunks/app-abc123.js`);

  test("segunda requisição de /_next/static/ não chega às origens", async () => {
    stubFetch(async () => new Response("js", { headers: { "Set-Cookie": "x=1" } }));
    expect(await (await run(asset())).text()).toBe("js");
    const cached = await run(asset());
    expect(await cached.text()).toBe("js");
    expect(cached.headers.get("X-Served-By")).toBe("edge-cache");
    expect(cached.headers.get("Set-Cookie")).toBeNull();
    expect(calls).toHaveLength(1);
  });

  test("não guarda erros nem páginas", async () => {
    stubFetch(async () => new Response("", { status: 404 }));
    await run(asset());
    stubFetch(async () => new Response("html"));
    await run(req());
    expect(store.size).toBe(0);
  });
});

describe("scheduled", () => {
  const runCron = () => worker.scheduled({}, env);
  const healthy = (ok: string[]) =>
    stubFetch(async (url) => {
      const up = ok.some((o) => url.startsWith(o));
      return new Response(null, {
        status: up ? 200 : 503,
        headers: up ? { "X-Health": HEALTH_MARKER } : {},
      });
    });

  test("tudo saudável e sem KEEP_WARM: nenhuma requisição", async () => {
    healthy([A, B, C]);
    await runCron();
    expect(calls).toHaveLength(0);
  });

  test("verifica com HEAD só as origens fora; recuperada sai do estado", async () => {
    setDown([A, B]);
    healthy([A]);
    await runCron();
    expect(proxied().map((c) => c.init.method)).toEqual(["HEAD", "HEAD"]);
    expect(proxied().some((c) => c.url.startsWith(C))).toBe(false);
    expect(downSet()).toEqual([B]);
    healthy([A, B, C]);
    calls = [];
    await runCron();
    expect(kv.store.has(STATE_KEY)).toBe(false);
  });

  test("KEEP_WARM pinga a origem e detecta queda (com confirmação)", async () => {
    env.KEEP_WARM = `${B}`;
    healthy([A, C]);
    await runCron();
    expect(calls.filter((c) => c.url.startsWith(B))).toHaveLength(2);
    expect(downSet()).toEqual([B]);
  });

  test("durante uma queda, mantém acordadas as reservas sem mexer no circuito", async () => {
    setDown([A]);
    healthy([]);
    await runCron();
    expect(woken()).toEqual([B, C].sort());
    expect(downSet()).toEqual([A]);
  });

  test("reserva acima da origem fora não é acordada", async () => {
    setDown([B]);
    healthy([A, C]);
    await runCron();
    expect(woken()).toEqual([C]);
  });

  test("GET sem o header do marcador não conta como saudável", async () => {
    setDown([A]);
    stubFetch(async () => new Response("jolivan-health-v1"));
    await runCron();
    expect(downSet()).toEqual([A]);
  });

  test("não reescreve o KV a cada execução durante a queda", async () => {
    setDown([A]);
    const put = mock(kv.put);
    kv.put = put;
    healthy([B, C]);
    await runCron();
    expect(put).not.toHaveBeenCalled();
  });

  test("renova o TTL quando a última escrita está velha", async () => {
    setDown([A], Date.now() - 6 * 60 * 1000);
    healthy([B, C]);
    await runCron();
    expect(JSON.parse(kv.store.get(STATE_KEY)!).writtenAt).toBeGreaterThan(Date.now() - 1000);
  });
});
