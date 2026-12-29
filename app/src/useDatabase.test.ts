import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { changeQuoteStatus, convertQuote, demoDatabase } from "./domain";
import type { Database } from "./domain";
import { saveAssemblyImport } from "./assemblyImport";

const hooks = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  effect: null as (() => (() => void) | void) | null,
}));
// Run the hook's async orchestration without a DOM renderer.
vi.mock("react", () => ({
  useState<T>(initial: T | (() => T)) {
    const index = hooks.index++;
    if (!(index in hooks.slots))
      hooks.slots[index] = typeof initial === "function" ? (initial as () => T)() : initial;
    return [hooks.slots[index], (next: T | ((value: T) => T)) => {
      hooks.slots[index] = typeof next === "function"
        ? (next as (value: T) => T)(hooks.slots[index] as T) : next;
    }];
  },
  useRef<T>(value: T) {
    const index = hooks.index++;
    if (!(index in hooks.slots)) hooks.slots[index] = { current: value };
    return hooks.slots[index];
  },
  useCallback: <T,>(callback: T) => callback,
  useEffect: (effect: () => (() => void) | void) => { hooks.effect = effect; },
}));
const server = vi.hoisted(() => ({
  data: {} as unknown,
  revision: 0,
  error: null as unknown,
  auth: null as ((event: string, session: { user: User } | null) => void) | null,
  reads: [] as string[],
  rpc: vi.fn(),
}));
vi.mock("./supabase", () => ({
  cloudEnabled: true,
  cloudConfigurationError: "",
  supabase: {
    auth: {
      onAuthStateChange: (callback: typeof server.auth) => {
        server.auth = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
    from: (table: string) => {
      let selection = "";
      const query = {
        select: (value: string) => { selection = value; return query; },
        eq: () => query, order: () => query, limit: () => query,
        maybeSingle: async () => ({ data: { company_id: "company", role: "owner" }, error: null }),
        single: async () => {
          server.reads.push(`${table}:${selection}`);
          const payload = structuredClone(server.data) as Database;
          return {
            data: { revision: server.revision, ...(selection.includes("->quotes") ? { quotes: payload.quotes } : { payload }) },
            error: server.error,
          };
        },
      };
      return query;
    },
    rpc: server.rpc,
  },
}));
import { errorMessage, useDatabase } from "./useDatabase";

const access = vi.hoisted(() => ({
  assertCompanyAccess: vi.fn(async () => {}),
  loadCompanyModules: vi.fn(async () => ["operation", "registry", "finance", "admin"]),
}));
vi.mock("./platform", () => access);

const companyCache = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./companyCache", () => ({
  readStoredCompanyCache: async (key: string) => structuredClone(companyCache.get(key) ?? null),
  writeStoredCompanyCache: async (key: string, value: unknown) => { companyCache.set(key, structuredClone(value)); },
  removeStoredCompanyCache: async (key: string) => { companyCache.delete(key); },
}));

const user: User = {
  id: "owner", email: "owner@example.test", aud: "authenticated",
  created_at: "2026-01-01T12:00:00Z", app_metadata: {}, user_metadata: {},
};
const cacheKey = "alpha-tec.company-cache.v1.owner";
const officialApproval = { at: "2026-12-23T09:00:00.000Z", approverName: "Responsável oficial" };
let cleanup: (() => void) | void;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}
function render() {
  hooks.index = 0;
  // oxlint-disable-next-line react-hooks/rules-of-hooks -- Hook execution is supplied by the test harness.
  return useDatabase();
}
function auth(event: string, nextUser: User | null = user) {
  server.auth?.(event, nextUser ? { user: nextUser } : null);
}
async function start() {
  render();
  cleanup = hooks.effect?.();
  auth("INITIAL_SESSION");
  await vi.waitFor(() => expect(render().data).not.toBeNull());
}
beforeEach(() => {
  hooks.slots = [];
  hooks.index = 0;
  hooks.effect = null;
  server.data = demoDatabase();
  server.revision = 0;
  server.error = null;
  server.reads = [];
  server.rpc.mockReset();
  access.assertCompanyAccess.mockReset().mockResolvedValue(undefined);
  companyCache.clear();
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("window", { setTimeout });
});
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
});

describe("sincronização da empresa", () => {
  it("bloqueia o painel e não lê os dados quando o contrato da empresa está suspenso", async () => {
    access.assertCompanyAccess.mockRejectedValue(new Error("Acesso da empresa suspenso. Fale com o administrador da plataforma."));
    render();
    cleanup = hooks.effect?.();
    auth("INITIAL_SESSION");
    await vi.waitFor(() => expect(render().cloud.mode).toBe("unavailable"));
    expect(render().cloud.error).toContain("suspenso");
    expect(render().data).toBeNull();
    expect(server.reads).toEqual([]);
  });

  it("só confirma o catálogo após a gravação e o reencontra ao carregar do servidor", async () => {
    const data = demoDatabase();
    data.clients[0].group = "Revendedor";
    server.data = data;
    await start();
    const client = data.clients[0];
    const input = { mode: "catalog" as const, company: `client:${client.id}`, clientId: client.id, quoteId: "", brand: "Movement",
      rows: [{ code: "M-01", description: "Esteira", quantity: "", price: "150" }] };
    const pending = deferred<void>();
    server.rpc.mockImplementationOnce(async (_name, { p_payload }) => {
      await pending.promise;
      server.data = structuredClone(p_payload);
      server.revision = 1;
      return { data: 1, error: null };
    });
    const confirmed = vi.fn();
    const save = render().commit((data) => saveAssemblyImport(data, input))?.then(confirmed);
    await vi.waitFor(() => expect(server.rpc).toHaveBeenCalledTimes(1));
    expect(confirmed).not.toHaveBeenCalled();
    pending.resolve();
    await save;
    expect(confirmed).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(companyCache.has(cacheKey)).toBe(true));
    companyCache.delete(cacheKey);
    await render().cloud.retry();
    const reloaded = render().data!;
    const quote = saveAssemblyImport(reloaded, {
      ...input, mode: "quote", quoteId: "assembly-cloud", rows: [{ ...input.rows[0], quantity: "2" }],
    });
    expect(quote.quotes.at(-1)?.items).toMatchObject([{ quantity: 2, price: 15000 }]);
  });

  it("usa a aprovação confirmada pelo servidor na OS que entrou na fila antes da confirmação", async () => {
    await start();
    const quoteId = render().data!.quotes[0].id;
    const pending = deferred<void>();
    server.rpc.mockImplementationOnce(async (_name, { p_payload }: { p_payload: Database }) => {
      await pending.promise;
      const saved = structuredClone(p_payload);
      Object.assign(saved.quotes[0].approval!, officialApproval);
      server.data = saved;
      server.revision = 1;
      return { data: 1, error: null };
    }).mockImplementationOnce(async (_name, { p_payload }: { p_payload: Database }) => {
      const stored = server.data as Database;
      if (JSON.stringify(p_payload.quotes[0].approval) !== JSON.stringify(stored.quotes[0].approval))
        return { data: null, error: { message: "Os termos de um orçamento aprovado são imutáveis." } };
      server.data = structuredClone(p_payload);
      server.revision = 2;
      return { data: 2, error: null };
    });

    const approval = render().commit((data) => changeQuoteStatus(data, quoteId, "Aprovado", {
      userId: user.id, name: user.email!,
    }, "2000-01-01T00:00:00.000Z"));
    const order = render().commit((data) => convertQuote(data, quoteId));
    const queuedOrderId = render().data!.quotes[0].orderId;
    pending.resolve();

    await Promise.all([approval, order]);
    expect(queuedOrderId).not.toBe("");
    expect(server.rpc.mock.calls[1][1].p_expected_revision).toBe(1);
    expect(render().data?.quotes[0]).toMatchObject({ orderId: queuedOrderId, approval: officialApproval });
    expect(render().data?.orders.some((item) => item.id === queuedOrderId)).toBe(true);
    await render().cloud.retry();
    expect(render().data?.quotes[0]).toMatchObject({ orderId: queuedOrderId, approval: officialApproval });
    expect(server.reads).toEqual(["company_data:payload, revision", "company_data:revision, quotes:payload->quotes", "company_data:revision"]);
  });

  it("descarta o cache anterior à confirmação de aprovações mesmo quando a revisão coincide", async () => {
    const draft = demoDatabase();
    const optimistic = changeQuoteStatus(draft, draft.quotes[0].id, "Aprovado", {
      userId: user.id, name: user.email!,
    }, "2000-01-01T00:00:00.000Z");
    const saved = structuredClone(optimistic);
    Object.assign(saved.quotes[0].approval!, officialApproval);
    companyCache.set(cacheKey, { companyId: "company", revision: 1, data: optimistic });
    server.data = saved;
    server.revision = 1;
    await start();
    expect(render().data?.quotes[0].approval).toMatchObject(officialApproval);
    expect(server.reads).toEqual(["company_data:payload, revision"]);
  });

  it("não reenvia a OS enfileirada se outra sessão gravou entre a aprovação e sua leitura", async () => {
    await start();
    const quoteId = render().data!.quotes[0].id;
    server.rpc.mockImplementationOnce(async (_name, { p_payload }: { p_payload: Database }) => {
      const saved = structuredClone(p_payload);
      Object.assign(saved.quotes[0].approval!, officialApproval);
      saved.settings.company = "Alterado em outra sessão";
      server.data = saved;
      server.revision = 2;
      return { data: 1, error: null };
    });

    const approval = render().commit((data) => changeQuoteStatus(data, quoteId, "Aprovado", {
      userId: user.id, name: user.email!,
    }));
    const order = render().commit((data) => convertQuote(data, quoteId));

    await expect(approval).rejects.toThrow("outra sessão");
    await expect(order).rejects.toThrow("Gravação cancelada");
    expect(server.rpc).toHaveBeenCalledOnce();
    expect(render().data?.settings.company).toBe("Alterado em outra sessão");
    expect(render().data?.quotes[0]).toMatchObject({ orderId: "", approval: officialApproval });
  });

  it("recusa antes de enviar a alteração de um módulo não liberado e grava as demais", async () => {
    access.loadCompanyModules.mockResolvedValueOnce(["registry", "finance"]);
    await start();
    server.rpc.mockResolvedValue({ data: 1, error: null });
    expect(() => render().commit((data) => ({ ...data, orders: data.orders.map((order, index) => index ? order : { ...order, title: "Alterada" }) })))
      .toThrow("módulo Operação, que não está liberado");
    expect(server.rpc).not.toHaveBeenCalled();
    await render().commit((data) => ({ ...data, settings: { ...data.settings, company: "Só cadastros" } }));
    expect(server.rpc).toHaveBeenCalledOnce();
  });

  it("não recarrega dados ou perde alterações quando SIGNED_IN se repete ao voltar à aba", async () => {
    await start();
    const pending = deferred<{ data: number; error: null }>();
    server.rpc.mockReturnValue(pending.promise);
    const next = demoDatabase();
    next.settings.company = "Alteracao em andamento";
    render().commit(next);
    await vi.waitFor(() => expect(server.rpc).toHaveBeenCalledTimes(1));
    auth("SIGNED_IN");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(server.reads).toHaveLength(1);
    expect(render().data?.settings.company).toBe(next.settings.company);
    expect(render().cloud.syncState).toBe("saving");
    pending.resolve({ data: 1, error: null });
    await vi.waitFor(() => expect(render().cloud.syncState).toBe("synced"));
  });

  it("valida a revisão do cache sem baixar novamente o documento, inclusive na revisão zero", async () => {
    companyCache.set(cacheKey, { version: 2, companyId: "company", revision: 0, data: server.data });
    await start();
    await vi.waitFor(() => expect(render().cloud.syncState).toBe("synced"));
    expect(server.reads).toEqual(["company_data:revision"]);
  });

  it("baixa a versão nova quando a revisão do servidor mudou", async () => {
    companyCache.set(cacheKey, { version: 2, companyId: "company", revision: 0, data: demoDatabase() });
    const updated = demoDatabase();
    updated.settings.company = "Empresa atualizada";
    server.data = updated;
    server.revision = 1;
    await start();
    await vi.waitFor(() => expect(render().data?.settings.company).toBe(updated.settings.company));
    expect(server.reads).toEqual(["company_data:revision", "company_data:payload, revision"]);
  });

  it("recupera após timeout, cancela gravações antigas na fila e permite uma nova tentativa explícita", async () => {
    await start();
    const failed = deferred<{ data: null; error: { code: string; message: string } }>();
    server.rpc.mockReturnValueOnce(failed.promise).mockResolvedValue({ data: 1, error: null });
    const next = demoDatabase();
    next.settings.company = "Nao salvo";
    const first = render().commit(next);
    const queued = render().commit({ ...next, settings: { ...next.settings, company: "Fila obsoleta" } });
    failed.resolve({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } });
    await expect(first).rejects.toMatchObject({ code: "57014" });
    await expect(queued).rejects.toThrow("Gravação cancelada");
    await vi.waitFor(() => expect(render().cloud.error).toContain("última versão salva foi recuperada"));
    expect(render().cloud.mode).toBe("loading");
    expect(render().cloud.syncState).toBe("synced");
    expect(render().cloud.saveVersion).toBe(0);
    expect(render().data?.settings.company).toBe(demoDatabase().settings.company);
    expect(server.rpc).toHaveBeenCalledTimes(1);
    render().commit(next);
    await vi.waitFor(() => expect(render().cloud.saveVersion).toBe(3));
    expect(server.rpc).toHaveBeenCalledTimes(2);
    expect(server.rpc.mock.calls[1][1].p_expected_revision).toBe(0);
  });

  it("bloqueia se a recuperação também falhar, sem substituir dados por demonstração", async () => {
    await start();
    server.error = { message: "Servidor indisponivel" };
    server.rpc.mockResolvedValue({ error: { code: "57014" }, data: null });
    render().commit(demoDatabase());
    await vi.waitFor(() => expect(render().cloud.mode).toBe("unavailable"));
    expect(render().data).toBeNull();
    expect(render().cloud.error).toContain("Falha ao recarregar");
    expect(() => render().commit(demoDatabase())).toThrow();
    server.error = null;
    await render().cloud.retry();
    expect(render().cloud.syncState).toBe("synced");
  });

  it("recupera a gravação que chegou ao servidor quando apenas a resposta foi perdida, sem reenviar", async () => {
    await start();
    const next = demoDatabase();
    next.settings.company = "Salvo apesar da resposta perdida";
    server.rpc.mockImplementationOnce(async () => {
      server.data = next;
      server.revision = 1;
      return { data: null, error: { message: "Failed to fetch" } };
    });
    render().commit(next);
    await vi.waitFor(() => expect(render().cloud.error).toContain("última versão salva foi recuperada"));
    expect(render().data?.settings.company).toBe(next.settings.company);
    expect(render().cloud.syncState).toBe("synced");
    expect(render().cloud.saveVersion).toBe(0);
    expect(server.rpc).toHaveBeenCalledTimes(1);
  });

  it("tenta de novo quando o gateway expira e a revisão do servidor não mudou", async () => {
    await start();
    const next = demoDatabase();
    next.settings.company = "Contrato novo";
    server.rpc.mockResolvedValueOnce({ data: null, error: { message: "upstream request timeout" }, status: 504 })
      .mockResolvedValueOnce({ data: 1, error: null, status: 200 });
    await render().commit(next);
    expect(server.rpc).toHaveBeenCalledTimes(2);
    expect(server.rpc.mock.calls[1][1].p_expected_revision).toBe(0);
    expect(render().cloud.error).toBe("");
    expect(render().data?.settings.company).toBe("Contrato novo");
  });

  it("ignora respostas de gravação de uma sessão encerrada", async () => {
    await start();
    const pending = deferred<{ data: number; error: null }>();
    server.rpc.mockReturnValue(pending.promise);
    render().commit(demoDatabase());
    await vi.waitFor(() => expect(server.rpc).toHaveBeenCalledTimes(1));
    auth("SIGNED_OUT", null);
    pending.resolve({ data: 1, error: null });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(render().data).toBeNull();
    expect(render().cloud.mode).toBe("login");
    expect(render().cloud.saveVersion).toBe(0);
  });

  it("não reabre uma sessão após logout quando SIGNED_IN já estava agendado", async () => {
    await start();
    auth("SIGNED_IN");
    auth("SIGNED_OUT", null);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(render().cloud.mode).toBe("login");
    expect(render().data).toBeNull();
    expect(server.reads).toHaveLength(1);
  });

  it("reabre a empresa pelo cache salvo em uma visita anterior e o apaga ao sair", async () => {
    await start();
    await vi.waitFor(() => expect(companyCache.has(cacheKey)).toBe(true));
    cleanup?.();
    hooks.slots = [];
    server.reads = [];
    await start();
    await vi.waitFor(() => expect(render().cloud.syncState).toBe("synced"));
    expect(server.reads).toEqual(["company_data:revision"]);
    auth("SIGNED_OUT", null);
    await vi.waitFor(() => expect(companyCache.has(cacheKey)).toBe(false));
  });

  it("explica o timeout sem atribuí-lo incorretamente ao carregamento", () => {
    expect(errorMessage({ code: "57014", message: "canceling statement due to statement timeout" }))
      .toContain("tempo limite da operação");
  });
});
