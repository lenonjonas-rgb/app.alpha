import { describe, expect, it, vi } from "vitest";
import { administratorPortalUrl, authPassword, displayLogin, loginEmail, masterOpensPanel, signInWithPin, switchPortalUrl, validPasswordPin } from "./userAccess";
import { authPassword as serverAuthPassword, firstNameBase, manageUsersHandler } from "../../supabase/functions/manage-users/handler";

const master = "00000000-0000-4000-8000-000000000001";
const user = "00000000-0000-4000-8000-000000000002";
const requestId = "00000000-0000-4000-8000-000000000003";
const company = "00000000-0000-4000-8000-000000000009";
const fields = { name: "João Silva", role: "technician", password: "4821", requestId, companyId: company };
const platform = () => reply({ platformAdmin: true, ownerCompany: null });
const companyMaster = () => reply({ platformAdmin: false, ownerCompany: company });
const request = (body: object = fields, token = "caller-token") => new Request("https://example.test", {
  method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body),
});
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const env = { url: "https://example.test", serviceKey: "server-only-key" };

describe("Seleção do portal pelo perfil", () => {
  const href = "https://example.test/?tecnico=1&origem=atalho#orders";
  it.each(["owner", "admin"] as const)("encaminha %s ao painel e preserva outros parâmetros e a página", (role) => {
    expect(administratorPortalUrl(role, false, href)).toBe("https://example.test/?origem=atalho#orders");
  });
  it.each(["technician", "manager"] as const)("não concede painel administrativo ao perfil %s", (role) => {
    expect(administratorPortalUrl(role, false, href)).toBeNull();
  });
  it.each(["owner", "admin", "technician"] as const)("preserva o aplicativo Android para %s", (role) => {
    expect(administratorPortalUrl(role, true, href)).toBeNull();
  });
  it("não redireciona quando o painel já está aberto", () => {
    expect(administratorPortalUrl("owner", false, "https://example.test/#orders")).toBeNull();
  });
  it("no APK, abre o painel completo apenas para o Master e respeita a escolha do modo técnico", () => {
    expect(masterOpensPanel("owner", null)).toBe(true);
    expect(masterOpensPanel("owner", "painel")).toBe(true);
    expect(masterOpensPanel("owner", "tecnico")).toBe(false);
    expect(masterOpensPanel("admin", null)).toBe(false);
    expect(masterOpensPanel("technician", null)).toBe(false);
    expect(switchPortalUrl(href, false)).toBe("https://example.test/?origem=atalho");
    expect(switchPortalUrl("https://example.test/#orders", true)).toBe("https://example.test/?tecnico=1");
  });
});

describe("Logins e criação de usuários", () => {
  it("normaliza primeiro nome, mantém e-mail Master e valida logins", () => {
    expect(firstNameBase("  João da Silva ")).toBe("joao");
    expect(firstNameBase("Érica Souza")).toBe("erica");
    expect(() => firstNameBase("123 Silva")).toThrow();
    expect(loginEmail(" JOAO2.AUPHA ")).toBe("joao2.aupha@users.aupha.invalid");
    expect(loginEmail("Master@example.com")).toBe("master@example.com");
    expect(displayLogin(loginEmail("joao.aupha"))).toBe("joao.aupha");
    expect(displayLogin("master@example.com")).toBe("master@example.com");
    expect(() => loginEmail("joao")).toThrow();
    expect(() => loginEmail("joao.aupha@")).toThrow();
  });
  it("nega anônimos e administrativos antes de chamar a criação Auth", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(reply({ message: "Denied" }, 403));
    const handler = manageUsersHandler(env, fetcher);
    expect((await handler(request(fields, ""))).status).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await handler(request())).status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][1]?.headers).toMatchObject({ Authorization: "Bearer caller-token" });
  });
  it("aceita apenas senha numérica com 4 dígitos ou mais e converte igual no app e no servidor", async () => {
    expect(validPasswordPin("1234")).toBe(true);
    expect(validPasswordPin("123")).toBe(false);
    expect(validPasswordPin("12a4")).toBe(false);
    expect(authPassword("1234")).toBe(serverAuthPassword("1234"));
    expect(authPassword("1234").length).toBeGreaterThanOrEqual(12);
    const signIn = vi.fn(async ({ password }: { email: string; password: string }) =>
      ({ error: password === "123456789012" ? null : { code: "invalid_credentials" } }));
    expect((await signInWithPin(signIn, "a@b.c", "123456789012")).error).toBeNull();
    expect(signIn.mock.calls.map(([credentials]) => credentials.password)).toEqual([authPassword("123456789012"), "123456789012"]);
    signIn.mockClear();
    await signInWithPin(signIn, "a@b.c", "senha-antiga");
    expect(signIn.mock.calls.map(([credentials]) => credentials.password)).toEqual(["senha-antiga"]);
  });
  it("valida nível e senha; equipe só pela plataforma e academia só pelo Master da empresa", async () => {
    const academy = { name: "João Silva", role: "client", clientId: "academia-1", password: "4821", requestId };
    for (const [invalid, context] of [[{ ...fields, role: "manager" }, platform], [{ ...fields, password: "123" }, platform],
      [{ ...fields, password: "12a4" }, platform], [{ ...fields, password: "uma-senha-segura-123" }, platform],
      [{ ...fields, requestId: "invalid" }, platform], [{ ...fields, role: "client" }, platform],
      [{ ...fields, clientId: "academia-1" }, platform], [{ ...fields, companyId: "x" }, platform],
      [{ ...academy, role: "technician", clientId: undefined }, companyMaster], [{ ...academy, clientId: undefined }, companyMaster]] as const) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(context());
      expect((await manageUsersHandler(env, fetcher)(request(invalid))).status).toBe(400);
      expect(fetcher).toHaveBeenCalledTimes(2);
    }
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(companyMaster());
    expect((await manageUsersHandler(env, fetcher)(request({ ...fields, role: "owner" }))).status).toBe(403);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("cria Auth somente no servidor, confirma membership e não retorna a senha", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply({ username: "joao2.aupha", userId: null }))
      .mockResolvedValueOnce(reply({ id: user }))
      .mockResolvedValueOnce(reply({ username: "joao2.aupha", userId: user }));
    const result = await manageUsersHandler(env, fetcher)(request());
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ username: "joao2.aupha", userId: user });
    expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toMatchObject({ email: "joao2.aupha@users.aupha.invalid", email_confirm: true,
      password: authPassword("4821") });
    expect(fetcher.mock.calls[3][1]?.headers).toMatchObject({ Authorization: "Bearer server-only-key" });
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).not.toHaveProperty("p_client_id");
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toMatchObject({ p_company: company, p_role: "technician" });
  });
  it("cria o usuário da academia enviando o cliente vinculado", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(companyMaster())
      .mockResolvedValueOnce(reply({ username: "joao.aupha", userId: null }))
      .mockResolvedValueOnce(reply({ id: user }))
      .mockResolvedValueOnce(reply({ username: "joao.aupha", userId: user }));
    const { companyId: _ignored, ...academy } = fields;
    const result = await manageUsersHandler(env, fetcher)(request({ ...academy, role: "client", clientId: " academia-1 " }));
    expect(result.status).toBe(201);
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toMatchObject({ p_role: "client", p_client_id: "academia-1" });
    expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).not.toHaveProperty("p_company");
  });
  it("repetição de operação concluída não cria duas contas", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply({ username: "joao.aupha", userId: user }));
    expect((await manageUsersHandler(env, fetcher)(request())).status).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
  it("confirma commit incerto antes de remover Auth", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply({ username: "joao.aupha", userId: null })).mockResolvedValueOnce(reply({ id: user }))
      .mockRejectedValueOnce(new Error("Network error")).mockResolvedValueOnce(reply({ username: "joao.aupha", userId: user }));
    expect((await manageUsersHandler(env, fetcher)(request())).status).toBe(200);
    expect(fetcher.mock.calls.some((call) => call[1]?.method === "DELETE")).toBe(false);
  });
  it("remove criação parcial e expõe falha de cleanup sem sucesso falso", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply({ username: "joao.aupha", userId: null })).mockResolvedValueOnce(reply({ id: user }))
      .mockResolvedValueOnce(reply({ message: "Membership failed" }, 400))
      .mockResolvedValueOnce(reply({ message: "Pending" }, 400))
      .mockRejectedValueOnce(new Error("Cleanup unavailable")).mockResolvedValueOnce(reply(null));
    const result = await manageUsersHandler(env, fetcher)(request());
    expect(result.status).toBe(502);
    expect((await result.json()).error).toContain("Master deve conferir");
    expect(fetcher.mock.calls[6][1]?.method).toBe("DELETE");
  });
  it("exclui pelo RPC autorizado antes de remover a conta e bloqueia o login quando a exclusão falha", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply({ message: "Database error deleting user" }, 500))
      .mockResolvedValueOnce(reply({ id: user }));
    const result = await manageUsersHandler(env, fetcher)(request({ action: "delete", userId: user }));
    expect(await result.json()).toEqual({ removed: true, blocked: true });
    expect(fetcher.mock.calls[2][0]).toContain("/rpc/remove_company_user");
    expect(fetcher.mock.calls[3][1]?.method).toBe("DELETE");
    expect(JSON.parse(String(fetcher.mock.calls[4][1]?.body))).toEqual({ ban_duration: "876000h" });
    const denied = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(companyMaster())
      .mockResolvedValueOnce(reply({ message: "Somente o administrador da plataforma pode alterar este usuário." }, 403));
    expect((await manageUsersHandler(env, denied)(request({ action: "delete", userId: user }))).status).toBe(403);
    expect(denied).toHaveBeenCalledTimes(3);
  });
  it("redefine senha com o PIN convertido somente após autorização", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply({ id: user }));
    expect((await manageUsersHandler(env, fetcher)(request({ action: "reset_password", userId: user, password: "9876" }))).status).toBe(200);
    expect(fetcher.mock.calls[2][0]).toContain("/rpc/check_company_user_change");
    expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toEqual({ password: authPassword("9876") });
  });
  it("suspende a empresa bloqueando cada login e só aceita a plataforma", async () => {
    const other = "00000000-0000-4000-8000-000000000004";
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(platform())
      .mockResolvedValueOnce(reply([user, other])).mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply({}, 500));
    const result = await manageUsersHandler(env, fetcher)(request({ action: "set_status", companyId: company, status: "suspended" }));
    expect(result.status).toBe(502);
    expect(JSON.parse(String(fetcher.mock.calls[3][1]?.body))).toEqual({ ban_duration: "876000h" });
    const denied = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ id: master })).mockResolvedValueOnce(companyMaster());
    expect((await manageUsersHandler(env, denied)(request({ action: "set_status", companyId: company, status: "active" }))).status).toBe(403);
    expect(denied).toHaveBeenCalledTimes(2);
  });
});
