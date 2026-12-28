import { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";
import { z } from "zod";
import { supabase } from "./supabase";
import { errorMessage } from "./useDatabase";
import { companyRoles, passwordPinPattern, roleLabels } from "./userAccess";
import { invokeManageUsers } from "./platform";
import type { Client } from "./domain";

const usersSchema = z.array(z.object({
  userId: z.uuid(), name: z.string(), login: z.string(),
  role: z.enum(companyRoles),
  clientId: z.string().nullish(),
}));
const createdSchema = z.object({ username: z.string(), userId: z.uuid() });

export function UserSettings({ clients }: { clients: Client[] }) {
  const [users, setUsers] = useState<z.infer<typeof usersSchema>>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resetting, setResetting] = useState<string | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const renew = () => { requestId.current = crypto.randomUUID(); };
  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const result = await supabase.rpc("list_company_users");
      if (result.error) throw result.error;
      setUsers(usersSchema.parse(result.data));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void Promise.resolve().then(refresh).catch((cause) => setError(errorMessage(cause))); }, [refresh]);
  const run = async (task: () => Promise<string>) => {
    setBusy(true); setError(""); setMessage("");
    try { setMessage(await task()); await refresh(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };
  const staff = users.filter((user) => user.role !== "client");
  const academyUsers = users.filter((user) => user.role === "client");
  return <section className="settings-section">
    <h2>Usuários</h2>
    <p>Os usuários da equipe (Master, Administrativo e Técnico) são liberados pelo administrador da plataforma conforme o contrato. Aqui você cria os acessos das academias, que veem somente os equipamentos e chamados da academia vinculada e abrem chamados pelo QR code.</p>
    {error && <p role="alert" className="error-message">{error}</p>}
    {message && <p role="status">{message}</p>}
    <h3>Equipe</h3>
    {loading && !users.length ? <p>Carregando usuários…</p> : <div className="table-wrap"><table>
      <thead><tr><th>Nome</th><th>Login</th><th>Nível</th></tr></thead>
      <tbody>{staff.map((user) => <tr key={user.userId}><td>{user.name}</td><td>{user.login}</td><td>{roleLabels[user.role]}</td></tr>)}</tbody>
    </table></div>}
    <h3>Usuários das academias</h3>
    {!loading && !academyUsers.length && <p className="muted">Nenhum usuário de academia cadastrado.</p>}
    {academyUsers.length > 0 && <div className="table-wrap"><table>
      <thead><tr><th>Nome</th><th>Login</th><th>Academia</th><th aria-label="Ações" /></tr></thead>
      <tbody>{academyUsers.map((user) => <tr key={user.userId}>
        <td>{user.name}</td><td>{user.login}</td>
        <td>{clients.find((client) => client.id === user.clientId)?.name ?? "academia removida"}</td>
        <td className="platform-row-actions">{resetting === user.userId
          ? <form className="user-reset" onSubmit={(event) => {
            event.preventDefault();
            const password = String(new FormData(event.currentTarget).get("password"));
            void run(async () => {
              await invokeManageUsers({ action: "reset_password", userId: user.userId, password }, "Não foi possível redefinir a senha.");
              setResetting(null);
              return `Senha de ${user.name} redefinida. Informe a nova senha em um canal privado.`;
            });
          }}>
            <input name="password" type="password" inputMode="numeric" pattern={passwordPinPattern} minLength={4} maxLength={20}
              required autoComplete="new-password" placeholder="Nova senha" aria-label={`Nova senha de ${user.name}`} disabled={busy} />
            <button className="button primary" disabled={busy}>Salvar</button>
            <button type="button" className="button secondary" onClick={() => setResetting(null)} disabled={busy}>Cancelar</button>
          </form>
          : <>
            <button className="icon-button" title="Redefinir senha" aria-label={`Redefinir senha de ${user.name}`} disabled={busy}
              onClick={() => setResetting(user.userId)}><KeyRound size={16} /></button>
            <button className="icon-button" title="Excluir usuário" aria-label={`Excluir ${user.name}`} disabled={busy} onClick={() => {
              if (!window.confirm(`Excluir ${user.name} (${user.login})? O login deixa de funcionar e não será reutilizado.`)) return;
              void run(async () => {
                await invokeManageUsers({ action: "delete", userId: user.userId }, "Não foi possível excluir o usuário.");
                return `${user.name} foi excluído.`;
              });
            }}><Trash2 size={16} /></button>
          </>}</td>
      </tr>)}</tbody>
    </table></div>}
    <h3>Novo usuário de academia</h3>
    <p>O login usa o primeiro nome: joao.aupha, joao2.aupha… Entregue a senha inicial em um canal privado; o usuário pode alterá-la depois.</p>
    <form onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      void run(async () => {
        const account = createdSchema.parse(await invokeManageUsers({
          name: String(fields.get("name")).trim(), role: "client", clientId: fields.get("clientId"),
          password: fields.get("password"), requestId: requestId.current,
        }, "Não foi possível confirmar o cadastro. Atualize a lista antes de tentar novamente."));
        form.reset(); renew();
        return `Usuário criado: ${account.username}. Informe o login e a senha inicial ao usuário.`;
      });
    }}>
      <div className="form-grid">
        <label className="field">Nome completo<input name="name" required maxLength={100} disabled={busy} onChange={renew} /></label>
        <label className="field">Academia<select name="clientId" required disabled={busy} defaultValue="" onChange={renew}>
          <option value="" disabled>Selecione a academia</option>
          {clients.filter((client) => client.active).map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
        </select></label>
        <label className="field">Senha inicial (somente números, mínimo 4)<input name="password" type="password" inputMode="numeric" pattern={passwordPinPattern} required minLength={4} maxLength={20} autoComplete="new-password" disabled={busy} onChange={renew} /></label>
      </div>
      <button className="button primary" disabled={busy || loading}>{busy ? "Salvando…" : "Criar usuário"}</button>
      <button type="button" className="button secondary" disabled={busy} onClick={() => { void refresh().catch((cause) => setError(errorMessage(cause))); }}>Atualizar lista</button>
      {error && <button type="button" className="button secondary" disabled={busy} onClick={() => {
        if (!window.confirm("Confira primeiro se o usuário já aparece na lista. Uma nova tentativa pode criar outra conta se o cadastro anterior tiver sido concluído. Iniciar nova tentativa?")) return;
        renew(); setError("");
      }}>Iniciar nova tentativa</button>}
    </form>
  </section>;
}
