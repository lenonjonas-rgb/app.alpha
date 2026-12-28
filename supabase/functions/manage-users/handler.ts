type Environment = { url: string; serviceKey: string };
type Reservation = { username: string; userId: string | null };
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Must match authPassword in app/src/userAccess.ts: numeric PINs are stretched to satisfy Supabase Auth length rules. */
export function authPassword(pin: string): string {
  return `AuphaPin#${pin}#Alpha-Tec`;
}

export function firstNameBase(name: string): string {
  const base = name.trim().split(/\s+/)[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!/^[a-z][a-z0-9]{0,39}$/.test(base)) throw new Error("Informe um primeiro nome com letras (até 40 caracteres).");
  return base;
}

export function manageUsersHandler(env: Environment, fetcher: typeof fetch = fetch) {
  const response = (status: number, body: object) => new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  async function api(path: string, token: string, method = "GET", body?: object) {
    const result = await fetcher(`${env.url}${path}`, {
      method, headers: { apikey: env.serviceKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await result.json();
    if (!result.ok) throw new Error(typeof data.message === "string" ? data.message : typeof data.msg === "string" ? data.msg : "Falha no serviço de usuários.");
    return data;
  }
  const rpc = (name: string, body: object) => api(`/rest/v1/rpc/${name}`, env.serviceKey, "POST", body);
  const banForever = "876000h";
  const failure = (cause: unknown, fallback: string) => cause instanceof Error ? cause.message : fallback;

  async function removeUser(actor: string, userId: unknown): Promise<Response> {
    if (typeof userId !== "string" || !uuid.test(userId)) return response(400, { error: "Usuário inválido." });
    try {
      // The RPC authorizes the caller and removes the company link before the Auth account is touched.
      await rpc("remove_company_user", { p_actor: actor, p_user: userId });
    } catch (cause) {
      return response(403, { error: failure(cause, "Não foi possível excluir o usuário.") });
    }
    try {
      await api(`/auth/v1/admin/users/${userId}`, env.serviceKey, "DELETE");
      return response(200, { removed: true });
    } catch {
      // Accounts referenced by history (e.g. finance audit) cannot be deleted; block their login instead.
      try {
        await api(`/auth/v1/admin/users/${userId}`, env.serviceKey, "PUT", { ban_duration: banForever });
        return response(200, { removed: true, blocked: true });
      } catch {
        return response(502, { error: "O usuário foi desvinculado da empresa, mas não foi possível bloquear o login. Tente excluir novamente." });
      }
    }
  }

  async function resetPassword(actor: string, userId: unknown, password: unknown): Promise<Response> {
    if (typeof userId !== "string" || !uuid.test(userId)) return response(400, { error: "Usuário inválido." });
    if (typeof password !== "string" || !/^\d{4,20}$/.test(password)) {
      return response(400, { error: "Use uma senha numérica de 4 a 20 dígitos." });
    }
    try {
      await rpc("check_company_user_change", { p_actor: actor, p_user: userId });
    } catch (cause) {
      return response(403, { error: failure(cause, "Sem permissão para alterar este usuário.") });
    }
    try {
      await api(`/auth/v1/admin/users/${userId}`, env.serviceKey, "PUT", { password: authPassword(password) });
      return response(200, { updated: true });
    } catch (cause) {
      return response(502, { error: failure(cause, "Não foi possível redefinir a senha.") });
    }
  }

  async function setStatus(actor: string, companyId: unknown, status: unknown): Promise<Response> {
    if (typeof companyId !== "string" || !uuid.test(companyId)
      || (status !== "active" && status !== "suspended" && status !== "cancelled")) {
      return response(400, { error: "Situação inválida." });
    }
    let users: unknown;
    try {
      users = await rpc("set_company_contract_status", { p_actor: actor, p_company: companyId, p_status: status });
    } catch (cause) {
      return response(409, { error: failure(cause, "Não foi possível alterar a situação.") });
    }
    const ids = Array.isArray(users) ? users.filter((id): id is string => typeof id === "string" && uuid.test(id)) : [];
    let failed = 0;
    for (const id of ids) {
      try { await api(`/auth/v1/admin/users/${id}`, env.serviceKey, "PUT", { ban_duration: status === "active" ? "none" : banForever }); }
      catch { failed += 1; }
    }
    if (failed) {
      return response(502, { error: `Situação salva, mas ${failed} login(s) não foram ${status === "active" ? "liberados" : "bloqueados"}. Aplique a situação novamente.` });
    }
    return response(200, { status, users: ids.length });
  }
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return response(405, { error: "Método não permitido." });
    if (!env.url || !env.serviceKey) return response(503, { error: "Serviço de usuários não configurado." });
    const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return response(401, { error: "Entre na conta Master para continuar." });
    let master: string;
    try {
      const user = await api("/auth/v1/user", token);
      if (typeof user.id !== "string" || !uuid.test(user.id)) throw new Error("Sessão inválida.");
      master = user.id;
    } catch {
      return response(401, { error: "Não foi possível validar a sessão. Entre novamente." });
    }
    let platformAdmin = false;
    let ownerCompany: string | null = null;
    try {
      // Authorization uses the caller's JWT, never a role supplied by the browser.
      const context = await api("/rest/v1/rpc/manage_users_context", token, "POST", {});
      platformAdmin = context?.platformAdmin === true;
      ownerCompany = typeof context?.ownerCompany === "string" ? context.ownerCompany : null;
    } catch {
      return response(403, { error: "Sem permissão para gerenciar usuários." });
    }
    if (!platformAdmin && !ownerCompany) return response(403, { error: "Sem permissão para gerenciar usuários." });
    let fields: Record<string, unknown>;
    try {
      const raw = await request.text();
      if (raw.length > 4096) throw new Error("Cadastro excede o tamanho permitido.");
      fields = JSON.parse(raw);
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) throw new Error("Cadastro inválido.");
    } catch (cause) {
      return response(400, { error: cause instanceof Error ? cause.message : "Cadastro inválido." });
    }
    const action = fields.action ?? "create";
    if (action === "delete") return removeUser(master, fields.userId);
    if (action === "reset_password") return resetPassword(master, fields.userId, fields.password);
    if (action === "set_status") {
      if (!platformAdmin) return response(403, { error: "Acesso restrito ao administrador da plataforma." });
      return setStatus(master, fields.companyId, fields.status);
    }
    if (action !== "create") return response(400, { error: "Ação inválida." });
    let base: string;
    const companyId = fields.companyId;
    try {
      if (typeof fields.name !== "string" || !fields.name.trim() || fields.name.trim().length > 100
        || typeof fields.password !== "string" || !/^\d{4,20}$/.test(fields.password)
        || (companyId === undefined
          ? fields.role !== "client"
          : typeof companyId !== "string" || !uuid.test(companyId)
            || (fields.role !== "owner" && fields.role !== "admin" && fields.role !== "technician"))
        || (fields.role === "client") !== (typeof fields.clientId === "string" && fields.clientId.trim().length > 0)
        || (fields.clientId !== undefined && (typeof fields.clientId !== "string" || fields.clientId.length > 200))
        || typeof fields.requestId !== "string" || !uuid.test(fields.requestId)) {
        throw new Error("Informe nome, nível, academia (para clientes) e senha numérica de 4 a 20 dígitos.");
      }
      base = firstNameBase(fields.name);
    } catch (cause) {
      return response(400, { error: cause instanceof Error ? cause.message : "Cadastro inválido." });
    }
    if (companyId !== undefined && !platformAdmin) {
      return response(403, { error: "Somente o administrador da plataforma cria usuários da equipe." });
    }
    let reservation: Reservation;
    const reserveArgs = {
      p_master: master, p_request_id: fields.requestId, p_base: base,
      p_name: fields.name, p_role: fields.role,
      ...(fields.role === "client" ? { p_client_id: String(fields.clientId).trim() } : {}),
      ...(companyId !== undefined ? { p_company: companyId } : {}),
    };
    try {
      reservation = await rpc("reserve_company_user", reserveArgs);
      if (reservation.userId) return response(200, reservation);
    } catch (cause) {
      return response(409, { error: cause instanceof Error ? cause.message : "Não foi possível reservar o login." });
    }
    let createdId: string | null = null;
    try {
      const created = await api("/auth/v1/admin/users", env.serviceKey, "POST", {
        email: `${reservation.username}@users.aupha.invalid`, password: authPassword(fields.password as string),
        email_confirm: true, user_metadata: { display_name: fields.name, username: reservation.username },
      });
      if (typeof created.id !== "string" || !uuid.test(created.id)) throw new Error("Resposta de criação inválida.");
      createdId = created.id;
      const completed = await rpc("complete_company_user", {
        p_master: master, p_request_id: fields.requestId, p_user_id: createdId,
      });
      return response(201, completed);
    } catch (cause) {
      // A timeout may occur after a successful database commit. Confirm before removing Auth.
      try {
        const completed: Reservation = await rpc("reserve_company_user", reserveArgs);
        if (completed.userId) return response(200, completed);
      } catch {
        // A non-complete reservation is expected here; deletion is FK-protected if it committed.
      }
      const cleanupErrors: string[] = [];
      if (!createdId) cleanupErrors.push("Se a resposta Auth foi interrompida, confira no Supabase se a conta foi criada antes de repetir.");
      if (createdId) {
        try { await api(`/auth/v1/admin/users/${createdId}`, env.serviceKey, "DELETE"); }
        catch { cleanupErrors.push("Não foi possível confirmar a remoção da conta Auth; o Master deve conferir o Supabase."); }
      }
      try { await rpc("fail_company_user", { p_master: master, p_request_id: fields.requestId }); }
      catch { cleanupErrors.push("Não foi possível finalizar a reserva; confira o cadastro antes de tentar novamente."); }
      return response(502, { error: [
        "Não foi possível confirmar o cadastro.",
        cause instanceof Error ? cause.message : "Falha no serviço de usuários.",
        ...cleanupErrors,
      ].join(" ") });
    }
  };
}
