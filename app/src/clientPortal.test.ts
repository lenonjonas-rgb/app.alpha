import { afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { demoDatabase } from "./domain";
import { equipmentLabelsHtml } from "./equipmentLabels";
import { averageServiceTime, formatDuration, formatServiceRequestNumber, openServiceRequestAsClient, serviceRequestDuration, serviceRequestOrderDraft, serviceRequestStatusLabel } from "./serviceRequests";
import type { ServiceRequest } from "./serviceRequests";
import { enforceBrowserSessionLimit } from "./sessionLimit";
import { browserSessionExpired, browserSessionExpiresAt, equipmentPageTarget, equipmentPageUrl } from "./userAccess";

const clearCaches = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("./companyCache", () => ({ clearStoredCompanyCaches: clearCaches }));

const company = "11111111-2222-4333-8444-555555555555";

describe("Limite de 4 horas no navegador", () => {
  afterEach(() => vi.useRealTimers());
  it("calcula o fim da sessão a partir do último login", () => {
    expect(browserSessionExpiresAt({ last_sign_in_at: "2026-01-01T08:00:00Z" })).toBe(Date.parse("2026-01-01T12:00:00Z"));
    expect(browserSessionExpiresAt({ last_sign_in_at: null })).toBe(0);
    const user = { last_sign_in_at: "2026-01-01T08:00:00Z" };
    expect(browserSessionExpired(user, false, Date.parse("2026-01-01T12:00:01Z"))).toBe(true);
    expect(browserSessionExpired(user, true, Date.parse("2026-01-01T12:00:01Z"))).toBe(false);
    expect(browserSessionExpired(user, false, Date.parse("2026-01-01T11:59:59Z"))).toBe(false);
  });
  it("encerra a sessão expirada e agenda o encerramento da sessão válida", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T11:00:00Z"));
    let listener: (event: string, session: unknown) => void = () => undefined;
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const client = { auth: {
      signOut,
      onAuthStateChange: (callback: typeof listener) => { listener = callback; return { data: { subscription: { unsubscribe: vi.fn() } } }; },
    } } as unknown as SupabaseClient;
    const stop = enforceBrowserSessionLimit(client);
    listener("INITIAL_SESSION", { user: { last_sign_in_at: "2026-01-01T06:59:00Z" } });
    await vi.advanceTimersByTimeAsync(1);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(clearCaches).toHaveBeenCalled();
    signOut.mockClear();
    listener("SIGNED_IN", { user: { last_sign_in_at: "2026-01-01T11:00:00Z" } });
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000 - 1000);
    expect(signOut).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(signOut).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe("QR code dos equipamentos", () => {
  it("gera e interpreta o endereço público do equipamento", () => {
    const url = equipmentPageUrl("https://app.example.test", company, "equip-1");
    expect(url).toBe(`https://app.example.test/?empresa=${company}&equipamento=equip-1`);
    expect(equipmentPageTarget(new URL(url).search)).toEqual({ companyId: company, equipmentId: "equip-1" });
    expect(equipmentPageTarget("?empresa=invalida&equipamento=equip-1")).toBeNull();
    expect(equipmentPageTarget(`?empresa=${company}`)).toBeNull();
  });
  it("monta etiquetas com QR e escapa nomes cadastrados", async () => {
    const data = demoDatabase();
    const unit = { ...data.equipment[0], name: "<script>alert(1)</script>" };
    const html = await equipmentLabelsHtml([unit], { origin: "https://app.example.test", companyId: company, company: "Alpha", client: "Academia & Cia",
      logo: "data:image/png;base64,AAAA", phone: "+55 (11) 98765-4321" });
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain("Um equipamento cuidado por");
    expect(html).toContain('class="logo" src="data:image/png;base64,AAAA"');
    expect(html).toContain("(11) 98765-4321");
    expect(html).toContain(unit.assetCode!);
    const withoutLogo = await equipmentLabelsHtml([unit], { origin: "https://app.example.test", companyId: company, company: "Alpha <b>", client: "A",
      logo: "javascript:alert(1)" });
    expect(withoutLogo).not.toContain("javascript:");
    expect(withoutLogo).toContain('class="company">Alpha &#60;b&#62;');
    expect(html).not.toContain("<script>");
    expect(html).toContain("Academia &#38; Cia");
  });
});

describe("Chamados das academias", () => {
  it("prepara a Nova OS do chamado com o id do chamado, título e observações", () => {
    const data = demoDatabase();
    const equipment = data.equipment.find((item) => item.clientId && !item.unlinked)!;
    const request: ServiceRequest = {
      id: "6b0f9c1e-1111-4222-8333-444455556666", number: 12, clientId: equipment.clientId, equipmentId: equipment.id,
      equipmentName: equipment.name, description: "Esteira desligando sozinha.", requesterName: "Recepção", photoCount: 2,
      status: "Aberto", orderId: null, response: "", createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z", finishedAt: null,
    };
    const draft = serviceRequestOrderDraft(data, request);
    expect(draft).toMatchObject({ id: request.id, clientId: equipment.clientId, equipmentId: equipment.id, photoCount: 2 });
    expect(draft.title).toContain("CH-0012");
    expect(draft.notes).toContain("Esteira desligando sozinha.");
    expect(() => serviceRequestOrderDraft(data, { ...request, clientId: "removido" })).toThrow("academia");
  });
  it("calcula o TMA só com os chamados finalizados", () => {
    const base = { createdAt: "2026-01-01T10:00:00Z", status: "OS gerada" as const };
    const requests = [
      { ...base, finishedAt: "2026-01-01T12:00:00Z" },
      { ...base, finishedAt: "2026-01-02T14:30:00Z" },
      { ...base, finishedAt: null },
    ];
    expect(serviceRequestDuration(requests[0])).toBe(2 * 3600000);
    expect(averageServiceTime(requests)).toEqual({ average: (2 + 28.5) / 2 * 3600000, count: 2 });
    expect(formatDuration(15.25 * 3600000)).toBe("15 h 15 min");
    expect(formatDuration(28.5 * 3600000)).toBe("1 d 4 h");
    expect(formatDuration(25 * 60000)).toBe("25 min");
    expect(averageServiceTime([requests[2]])).toBeNull();
    expect(serviceRequestStatusLabel(requests[0])).toBe("Finalizado");
    expect(serviceRequestStatusLabel(requests[2])).toBe("OS gerada");
    expect(formatServiceRequestNumber({ number: 7 })).toBe("CH-0007");
  });
});

describe("chamado pelo QR", () => {
  function fakeClient(role: string) {
    const calls: string[] = [];
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { role }, error: null }) };
    const client = {
      auth: {
        signInWithPassword: async ({ email }: { email: string }) => { calls.push(`login:${email}`); return { data: { user: { id: "u1" } }, error: null }; },
        signOut: async () => { calls.push("logout"); return { error: null }; },
      },
      from: () => query,
      rpc: async (fn: string) => {
        calls.push(fn);
        return { data: { id: "r1", number: 3, clientId: "c1", equipmentId: "e1", equipmentName: "Esteira", description: "Parou de ligar",
          requesterName: "Academia", status: "Aberto", orderId: null, response: null, createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z" }, error: null };
      },
    };
    return { calls, client: client as unknown as Parameters<typeof openServiceRequestAsClient>[0] };
  }
  const input = { companyId: "co", equipmentId: "e1", login: "academia.aupha", password: "abcd", description: "Parou de ligar", photos: [] };

  it("exige usuário e senha da academia a cada chamado e não mantém a sessão", async () => {
    const { calls, client } = fakeClient("client");
    expect((await openServiceRequestAsClient(client, input)).number).toBe(3);
    expect(calls).toEqual(["login:academia.aupha@users.aupha.invalid", "open_service_request", "logout"]);
  });

  it("recusa login da equipe na página do QR", async () => {
    const { calls, client } = fakeClient("owner");
    await expect(openServiceRequestAsClient(client, input)).rejects.toThrow("usuário e a senha da academia");
    expect(calls).not.toContain("open_service_request");
    expect(calls.at(-1)).toBe("logout");
  });
});
