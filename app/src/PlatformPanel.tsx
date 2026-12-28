import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import {
  ArrowLeft, Building2, CheckCircle2, ExternalLink, FileText, KeyRound, LoaderCircle, LogIn, LogOut,
  Plus, RefreshCw, Search, Trash2, Users, Wallet,
} from "lucide-react";
import { supabase } from "./supabase";
import { errorMessage } from "./useDatabase";
import { currency, displayDate, emptyDatabase, localDay } from "./domain";
import { formatCnpj, isValidCnpj, lookupCompanyByCnpj, normalizeCnpj } from "./cnpj";
import type { CompanyRegistration } from "./cnpj";
import { loginEmail, passwordPinPattern, roleLabels, signInWithPin } from "./userAccess";
import {
  companyUsersSchema, contractInput, contractStatusLabels, contractStatuses, invokeManageUsers,
  platformCompaniesSchema, readPdf, usersOverLimit,
} from "./platform";
import type { CompanyUser, ContractInput, ContractStatus, PlatformCompany } from "./platform";
import { allModuleIds, moduleLabels, systemModules } from "./modules";
import "./App.css";
import "./CloudAccess.css";
import "./PlatformPanel.css";

const statusBadge: Record<ContractStatus, string> = { active: "green", suspended: "amber", cancelled: "red" };

export default function PlatformPanel() {
  const [user, setUser] = useState<User | null>(null);
  const [state, setState] = useState<"checking" | "login" | "denied" | "ready">(supabase ? "checking" : "denied");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let sequence = 0;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION" && event !== "SIGNED_IN" && event !== "SIGNED_OUT") return;
      const request = ++sequence;
      if (!session) { setUser(null); setState("login"); return; }
      setState("checking");
      void Promise.resolve().then(async () => {
        const result = await client.rpc("platform_is_admin");
        if (request !== sequence) return;
        setUser(session.user);
        setState(!result.error && result.data === true ? "ready" : "denied");
      });
    });
    return () => { sequence += 1; data.subscription.unsubscribe(); };
  }, []);
  const signOut = () => void supabase?.auth.signOut();
  if (state === "checking") return <main className="cloud-screen"><p className="cloud-card" role="status">Verificando acesso…</p></main>;
  if (state === "login" || state === "denied") return <main className="cloud-screen">
    <section className="cloud-card platform-login">
      <p className="cloud-eyebrow">ALPHA TEC / PLATAFORMA</p>
      <h1>Painel da plataforma</h1>
      {state === "denied" ? <>
        <p className="cloud-description" role="alert">Acesso restrito ao administrador da plataforma.</p>
        <div className="cloud-buttons">
          <a className="button primary" href="/">Abrir o sistema</a>
          {supabase && <button className="button secondary" onClick={signOut}>Sair da conta</button>}
        </div>
      </> : <form className="cloud-form" onSubmit={async (event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const client = supabase;
        if (!client) return;
        setBusy(true); setError("");
        try {
          const result = await signInWithPin((credentials) => client.auth.signInWithPassword(credentials),
            loginEmail(String(fields.get("login"))), String(fields.get("password")));
          if (result.error) throw result.error;
        } catch (cause) { setError(errorMessage(cause)); }
        finally { setBusy(false); }
      }}>
        <p className="cloud-description">Entre com a conta do administrador do ecossistema.</p>
        {error && <div className="cloud-error" role="alert">{error}</div>}
        <label>Usuário ou e-mail<input name="login" autoComplete="username" required /></label>
        <label>Senha<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="button primary" disabled={busy}><LogIn size={17} />{busy ? "Entrando…" : "Entrar"}</button>
      </form>}
    </section>
  </main>;
  return <div className="platform-shell">
    <header className="platform-topbar">
      <div className="platform-brand"><strong>ALPHA <span>TEC</span></strong><small>Painel da plataforma</small></div>
      <div className="platform-topbar-actions">
        <span className="platform-user">{user?.email?.replace("@users.aupha.invalid", "")}</span>
        <a className="button secondary" href="/"><ExternalLink size={15} />Abrir o sistema</a>
        <button className="button secondary" onClick={signOut}><LogOut size={15} />Sair</button>
      </div>
    </header>
    <main className="main-content"><PlatformHome currentUserId={user?.id ?? ""} /></main>
  </div>;
}

function PlatformHome({ currentUserId }: { currentUserId: string }) {
  const [companies, setCompanies] = useState<PlatformCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(() => new URLSearchParams(location.hash.slice(1)).get("empresa"));
  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const result = await supabase.rpc("platform_list_companies");
      if (result.error) throw result.error;
      setCompanies(platformCompaniesSchema.parse(result.data));
      setError("");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);
  const open = (id: string | null) => {
    setSelected(id);
    history.replaceState(null, "", id ? `#empresa=${id}` : location.pathname + location.search);
    window.scrollTo(0, 0);
  };
  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("pt-BR");
    return term ? companies.filter((company) => [company.name, company.contract?.document ?? "", company.contract?.plan ?? "",
      company.contract?.contactName ?? ""].some((value) => value.toLocaleLowerCase("pt-BR").includes(term))) : companies;
  }, [companies, query]);
  const active = companies.filter((company) => (company.contract?.status ?? "active") === "active");
  const revenue = active.reduce((sum, company) => sum + (company.contract?.monthlyCents ?? 0), 0);
  const seats = companies.reduce((sum, company) => sum + company.users, 0);
  const limits = companies.reduce((sum, company) => sum + (company.contract?.userLimit ?? 0), 0);
  if (selected === "nova") return <NewCompany onCancel={() => open(null)} onCreated={async (id) => { await refresh(); open(id); }} />;
  const company = companies.find((item) => item.id === selected);
  if (selected && company) return <CompanyDetail company={company} currentUserId={currentUserId}
    onBack={() => open(null)} onChanged={refresh} />;
  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">ALPHA TEC / PLATAFORMA</div>
        <h1>Empresas clientes</h1>
        <p>Empresas que usam o sistema, contratos e usuários liberados.</p>
      </div>
      <button className="button primary" onClick={() => open("nova")}><Plus size={16} />Nova empresa</button>
    </div>
    <section className="metric-strip platform-metrics" aria-label="Resumo da plataforma">
      <div className="metric"><span className="metric-icon blue"><Building2 size={19} /></span><div><small>Empresas ativas</small><strong>{active.length}</strong></div></div>
      <div className="metric"><span className="metric-icon amber"><Users size={19} /></span><div><small>Usuários da equipe / liberados</small><strong>{seats} / {limits}</strong></div></div>
      <div className="metric"><span className="metric-icon green"><Wallet size={19} /></span><div><small>Receita mensal (ativas)</small><strong>{currency(revenue)}</strong></div></div>
    </section>
    {error && <p role="alert" className="error-message">{error}</p>}
    <div className="platform-toolbar">
      <label className="platform-search"><Search size={15} /><input type="search" placeholder="Buscar por empresa, CNPJ, plano ou contato" value={query}
        onChange={(event) => setQuery(event.target.value)} aria-label="Buscar empresas" /></label>
      <button className="button secondary" onClick={() => void refresh()} disabled={loading}><RefreshCw size={15} />Atualizar</button>
    </div>
    {loading && !companies.length ? <p role="status">Carregando empresas…</p> : <div className="table-wrap platform-table"><table>
      <thead><tr><th>Empresa</th><th>CNPJ</th><th>Plano</th><th>Módulos</th><th>Situação</th><th>Usuários</th><th>Mensalidade</th><th>Vencimento</th></tr></thead>
      <tbody>
        {filtered.map((item) => <tr key={item.id} tabIndex={0} onClick={() => open(item.id)}
          onKeyDown={(event) => { if (event.key === "Enter") open(item.id); }}>
          <td><strong>{item.name}</strong>{item.contract?.contactName && <small>{item.contract.contactName}</small>}</td>
          <td>{item.contract?.document ? formatCnpj(item.contract.document) : "—"}</td>
          <td>{item.contract?.plan ?? <span className="muted">Sem contrato</span>}</td>
          <td>{item.contract ? moduleLabels(item.contract.modules) : "Todos"}</td>
          <td>{item.contract ? <span className={`badge ${statusBadge[item.contract.status]}`}>{contractStatusLabels[item.contract.status]}</span> : "—"}</td>
          <td className={usersOverLimit(item) ? "platform-full" : undefined}>{item.users}{item.contract ? ` / ${item.contract.userLimit}` : ""}
            {item.clientUsers > 0 && <small>+{item.clientUsers} academia(s)</small>}</td>
          <td>{item.contract ? currency(item.contract.monthlyCents) : "—"}</td>
          <td>{item.contract ? `Dia ${item.contract.dueDay}` : "—"}</td>
        </tr>)}
        {!filtered.length && <tr><td colSpan={8} className="muted">Nenhuma empresa encontrada.</td></tr>}
      </tbody>
    </table></div>}
  </>;
}

type ContractDefaults = Partial<Omit<ContractInput, "endDate"> & { endDate: string | null }> | null | undefined;

function ContractFields({ contract, disabled, nameField, onRegistration }: {
  contract?: ContractDefaults; disabled: boolean; nameField?: ReactNode;
  onRegistration?: (registration: CompanyRegistration | null) => void;
}) {
  const [cnpj, setCnpj] = useState(contract?.document ?? "");
  const [lookup, setLookup] = useState<{ status: "idle" | "loading" | "found" | "error"; message: string; registration?: CompanyRegistration }>({ status: "idle", message: "" });
  const wrapper = useRef<HTMLDivElement>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const consult = (value: string) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLookup({ status: "loading", message: "" });
    const timer = window.setTimeout(() => current.abort(), 15000);
    lookupCompanyByCnpj(value, current.signal).then((found) => {
      if (controller.current !== current) return;
      const fill = (field: string, text: string) => {
        const input = wrapper.current?.querySelector<HTMLInputElement>(`[name="${field}"]`);
        if (input && !input.value.trim() && text) input.value = text;
      };
      fill("contactEmail", found.email);
      fill("contactPhone", found.phone.split(" / ")[0] ?? "");
      setLookup({ status: "found", message: "", registration: found });
      onRegistration?.(found);
    }, (cause) => {
      if (controller.current !== current) return;
      setLookup({ status: "error", message: current.signal.aborted ? "A consulta demorou demais." : errorMessage(cause) });
    }).finally(() => window.clearTimeout(timer));
  };
  const found = lookup.registration;
  return <div ref={wrapper}>
    <h2>Dados da empresa</h2>
    <div className="form-grid">
      <label className="field">CNPJ (preenche os dados automaticamente)<span className="platform-inline">
        <input name="document" value={formatCnpj(cnpj)} inputMode="numeric" placeholder="00.000.000/0000-00" disabled={disabled}
          aria-describedby="platform-cnpj-status" onChange={(event) => {
            const next = normalizeCnpj(event.target.value).slice(0, 14);
            setCnpj(next);
            controller.current?.abort();
            controller.current = null;
            setLookup({ status: "idle", message: "" });
            onRegistration?.(null);
            if (next.length === 14 && isValidCnpj(next)) consult(next);
          }} />
        {lookup.status === "loading" && <LoaderCircle size={17} className="cnpj-spinner" aria-hidden="true" />}
        {lookup.status === "error" && <button type="button" className="button secondary" disabled={disabled} onClick={() => consult(cnpj)}><Search size={15} />Consultar de novo</button>}
      </span></label>
      {nameField}
    </div>
    <div id="platform-cnpj-status" aria-live="polite">
      {lookup.status === "loading" && <p className="muted">Consultando os dados do CNPJ…</p>}
      {found && <p className="platform-found"><CheckCircle2 size={15} />{found.legalName}{found.address ? ` · ${found.address}` : ""}{found.registrationStatus ? ` · ${found.registrationStatus}` : ""}</p>}
      {lookup.status === "error" && <p role="alert" className="error-message">{lookup.message} Preencha os dados manualmente.</p>}
      {cnpj.length === 14 && !isValidCnpj(cnpj) && <p className="error-message">CNPJ inválido. Confira os dígitos.</p>}
    </div>
    <div className="form-grid">
      <label className="field">Responsável / contato<input name="contactName" defaultValue={contract?.contactName ?? ""} maxLength={100} disabled={disabled} /></label>
      <label className="field">E-mail<input name="contactEmail" type="email" defaultValue={contract?.contactEmail ?? ""} maxLength={200} disabled={disabled} /></label>
      <label className="field">Telefone / WhatsApp<input name="contactPhone" defaultValue={contract?.contactPhone ?? ""} maxLength={40} disabled={disabled} /></label>
    </div>
    <h2>Contrato</h2>
    <div className="form-grid">
      <label className="field">Plano *<input name="plan" required defaultValue={contract?.plan ?? ""} maxLength={100} disabled={disabled} /></label>
      <label className="field">Valor mensal (R$) *<input name="monthly" type="number" min="0" step="0.01" required
        defaultValue={contract?.monthlyCents !== undefined ? (contract.monthlyCents / 100).toFixed(2) : ""} disabled={disabled} /></label>
      <label className="field">Dia de vencimento *<input name="dueDay" type="number" min="1" max="31" required defaultValue={contract?.dueDay ?? 10} disabled={disabled} /></label>
      <label className="field">Limite de usuários *<input name="userLimit" type="number" min="1" max="1000" required defaultValue={contract?.userLimit ?? 3} disabled={disabled} /></label>
      <label className="field">Início do contrato *<input name="startDate" type="date" required defaultValue={contract?.startDate ?? localDay()} disabled={disabled} /></label>
      <label className="field">Término (opcional)<input name="endDate" type="date" defaultValue={contract?.endDate ?? ""} disabled={disabled} /></label>
      <label className="field platform-wide">Observações<textarea name="notes" rows={3} maxLength={2000} defaultValue={contract?.notes ?? ""} disabled={disabled} /></label>
    </div>
    <h2>Módulos liberados</h2>
    <p className="muted">A empresa só vê no menu os módulos marcados, e o servidor recusa gravações dos módulos não liberados (chamados, app do técnico e portal da academia exigem Operação). Configurações fica sempre disponível.</p>
    <div className="platform-modules">
      {systemModules.map((module) => <label key={module.id} className="platform-module">
        <input type="checkbox" name="modules" value={module.id} disabled={disabled}
          defaultChecked={(contract?.modules ?? allModuleIds).includes(module.id)} />
        <span><strong>{module.label}</strong><small>{module.description}</small></span>
      </label>)}
    </div>
  </div>;
}

function PdfField({ current, value, onChange, onOpen, disabled }: {
  current: string | null; value: { name: string; data: string } | null | undefined;
  onChange: (value: { name: string; data: string } | null | undefined) => void; onOpen?: () => void; disabled: boolean;
}) {
  const [error, setError] = useState("");
  const name = value === undefined ? current : value?.name ?? null;
  return <div className="platform-pdf">
    <FileText size={18} />
    <div>
      <strong>Contrato assinado (PDF)</strong>
      <span>{name ?? "Nenhum arquivo anexado"}{value !== undefined && " · alteração ainda não salva"}</span>
      {error && <span role="alert" className="error-message">{error}</span>}
    </div>
    {name && value === undefined && onOpen && <button type="button" className="button secondary" onClick={onOpen} disabled={disabled}>Abrir</button>}
    <label className="button secondary">{name ? "Substituir" : "Anexar PDF"}
      <input type="file" accept="application/pdf" hidden disabled={disabled} onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        setError("");
        readPdf(file).then(onChange, (cause) => setError(errorMessage(cause)));
      }} /></label>
    {name && <button type="button" className="button secondary danger" disabled={disabled} onClick={() => onChange(current ? null : undefined)}>Remover</button>}
  </div>;
}

function NewCompany({ onCancel, onCreated }: { onCancel: () => void; onCreated: (id: string) => Promise<void> }) {
  const [registration, setRegistration] = useState<CompanyRegistration | null>(null);
  const [name, setName] = useState("");
  const [attachment, setAttachment] = useState<{ name: string; data: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      if (!supabase) throw new Error("Supabase não configurado.");
      const companyName = name.trim();
      if (!companyName) throw new Error("Informe o nome da empresa.");
      const contract = contractInput(fields);
      const profile: CompanyRegistration = registration && registration.cnpj === contract.document ? registration : {
        cnpj: contract.document, legalName: companyName, tradeName: companyName, registrationStatus: "", openingDate: "",
        address: "", phone: contract.contactPhone, email: contract.contactEmail, raw: {},
      };
      const payload = emptyDatabase(companyName, contract.contactName || companyName, profile);
      const result = await supabase.rpc("platform_create_company", {
        p_name: companyName, p_payload: payload,
        p_contract: attachment ? { ...contract, attachment } : contract,
      });
      if (result.error) throw result.error;
      await onCreated(String(result.data));
    } catch (cause) { setError(errorMessage(cause)); setBusy(false); }
  };
  return <>
    <div className="page-heading">
      <div>
        <button className="text-button" onClick={onCancel}><ArrowLeft size={15} />Voltar às empresas</button>
        <h1>Nova empresa</h1>
        <p>Digite o CNPJ: os dados da empresa são preenchidos automaticamente. Depois complete o contrato e crie o usuário Master dela.</p>
      </div>
    </div>
    <form className="settings-section" onSubmit={submit}>
      {error && <p role="alert" className="error-message">{error}</p>}
      <ContractFields disabled={busy} onRegistration={(found) => {
        setRegistration(found);
        if (found) setName(found.tradeName || found.legalName);
      }} nameField={<label className="field">Nome da empresa *<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} disabled={busy} /></label>} />
      <PdfField current={null} value={attachment} onChange={setAttachment} disabled={busy} />
      <div className="platform-actions">
        <button className="button primary" disabled={busy}><Building2 size={16} />{busy ? "Criando…" : "Criar empresa"}</button>
        <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>Cancelar</button>
      </div>
    </form>
  </>;
}

function CompanyDetail({ company, currentUserId, onBack, onChanged }: {
  company: PlatformCompany; currentUserId: string; onBack: () => void; onChanged: () => Promise<void>;
}) {
  const contract = company.contract;
  const [attachment, setAttachment] = useState<{ name: string; data: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<ContractStatus>(contract?.status ?? "active");
  const run = async (task: () => Promise<string | void>) => {
    setBusy(true); setError(""); setMessage("");
    try { const done = await task(); if (done) setMessage(done); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };
  const openPdf = () => void run(async () => {
    if (!supabase) throw new Error("Supabase não configurado.");
    const tab = window.open("", "_blank");
    const result = await supabase.rpc("platform_contract_attachment", { p_company: company.id });
    if (result.error) { tab?.close(); throw result.error; }
    const file = result.data as { name: string; data: string } | null;
    if (!file) { tab?.close(); throw new Error("Nenhum PDF anexado."); }
    const blob = await (await fetch(file.data)).blob();
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url; else window.open(url, "_blank");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  return <>
    <div className="page-heading">
      <div>
        <button className="text-button" onClick={onBack}><ArrowLeft size={15} />Voltar às empresas</button>
        <h1>{company.name}</h1>
        <p>Cliente desde {displayDate(company.createdAt.slice(0, 10))}{contract ? ` · ${contract.plan}` : " · sem contrato cadastrado"}</p>
      </div>
      {contract && <span className={`badge ${statusBadge[contract.status]}`}>{contractStatusLabels[contract.status]}</span>}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    {message && <p role="status" className="platform-message">{message}</p>}
    <form className="settings-section" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(async () => {
        if (!supabase) throw new Error("Supabase não configurado.");
        const input = contractInput(fields);
        const result = await supabase.rpc("platform_save_contract", {
          p_company: company.id, p_contract: attachment === undefined ? input : { ...input, attachment },
        });
        if (result.error) throw result.error;
        setAttachment(undefined);
        await onChanged();
        return "Contrato salvo.";
      });
    }}>
      <ContractFields contract={contract} disabled={busy} key={contract?.updatedAt ?? "novo"} />
      <PdfField current={contract?.attachmentName ?? null} value={attachment} onChange={setAttachment} onOpen={openPdf} disabled={busy} />
      <div className="platform-actions"><button className="button primary" disabled={busy}>{busy ? "Salvando…" : "Salvar contrato"}</button></div>
    </form>
    {contract && <section className="settings-section">
      <h2>Situação do contrato</h2>
      <p className="muted">Suspenso ou cancelado bloqueia o login de todos os usuários da empresa (equipe e academias). Ao reativar, os logins são liberados.</p>
      <div className="platform-inline">
        <select aria-label="Situação do contrato" value={status} disabled={busy} onChange={(event) => setStatus(event.target.value as ContractStatus)}>
          {contractStatuses.map((item) => <option key={item} value={item}>{contractStatusLabels[item]}</option>)}
        </select>
        <button className="button primary" disabled={busy} onClick={() => {
          if (status !== "active" && !window.confirm(`${contractStatusLabels[status]}: todos os usuários de ${company.name} perderão o acesso. Continuar?`)) return;
          void run(async () => {
            const result = await invokeManageUsers<{ users: number }>({ action: "set_status", companyId: company.id, status },
              "Não foi possível alterar a situação. Aplique novamente.");
            await onChanged();
            return `Situação alterada para ${contractStatusLabels[status]} (${result.users} login(s) ${status === "active" ? "liberados" : "bloqueados"}).`;
          });
        }}>Aplicar situação</button>
      </div>
    </section>}
    <CompanyUsers company={company} currentUserId={currentUserId} onChanged={onChanged} />
  </>;
}

function CompanyUsers({ company, currentUserId, onChanged }: {
  company: PlatformCompany; currentUserId: string; onChanged: () => Promise<void>;
}) {
  const [users, setUsers] = useState<CompanyUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resetting, setResetting] = useState<string | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const renew = () => { requestId.current = crypto.randomUUID(); };
  const refresh = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      const result = await supabase.rpc("platform_list_company_users", { p_company: company.id });
      if (result.error) throw result.error;
      setUsers(companyUsersSchema.parse(result.data));
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setLoading(false); }
  }, [company.id]);
  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);
  const run = async (task: () => Promise<string>) => {
    setBusy(true); setError(""); setMessage("");
    try { setMessage(await task()); await refresh(); await onChanged(); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  };
  const staff = users.filter((user) => user.role !== "client").length;
  const limit = company.contract?.userLimit;
  const full = limit !== undefined && staff >= limit;
  const blocked = company.contract && company.contract.status !== "active";
  return <section className="settings-section">
    <h2>Usuários</h2>
    <p className="muted">Equipe: <strong>{staff}{limit !== undefined ? ` de ${limit} liberados` : ""}</strong>. Usuários das academias são criados pelo Master da empresa e não contam no limite. Cada usuário pode trocar a própria senha em "Alterar minha senha".</p>
    {error && <p role="alert" className="error-message">{error}</p>}
    {message && <p role="status" className="platform-message">{message}</p>}
    {loading && !users.length ? <p role="status">Carregando usuários…</p> : <div className="table-wrap"><table>
      <thead><tr><th>Nome</th><th>Login</th><th>Nível</th><th aria-label="Ações" /></tr></thead>
      <tbody>{users.map((user) => {
        const self = user.userId === currentUserId;
        const locked = self || user.platformAdmin;
        return <tr key={user.userId}>
          <td>{user.name}{user.platformAdmin && <small>Administrador da plataforma</small>}</td>
          <td>{user.login}</td>
          <td>{user.role === "client" ? `Cliente · ${user.clientName ?? "academia removida"}` : locked ? roleLabels[user.role]
            : <select aria-label={`Nível de ${user.name}`} value={user.role} disabled={busy} onChange={(event) => {
              const role = event.target.value as "owner" | "admin" | "technician";
              if (!window.confirm(`Alterar ${user.name} para ${roleLabels[role]}?`)) return;
              void run(async () => {
                if (!supabase) throw new Error("Supabase não configurado.");
                const result = await supabase.rpc("platform_set_user_role", { p_user_id: user.userId, p_role: role });
                if (result.error) throw result.error;
                return "Nível atualizado. O usuário deve entrar novamente para ver a mudança.";
              });
            }}>
              {user.role === "manager" && <option value="manager">Gestor legado</option>}
              <option value="owner">Master</option><option value="admin">Administrativo</option><option value="technician">Técnico</option>
            </select>}</td>
          <td className="platform-row-actions">{!locked && (resetting === user.userId
            ? <form className="platform-inline" onSubmit={(event) => {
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
              <button className="icon-button danger" title="Excluir usuário" aria-label={`Excluir ${user.name}`} disabled={busy} onClick={() => {
                if (!window.confirm(`Excluir ${user.name} (${user.login})? O login deixa de funcionar e não será reutilizado.`)) return;
                void run(async () => {
                  const result = await invokeManageUsers<{ blocked?: boolean }>({ action: "delete", userId: user.userId }, "Não foi possível excluir o usuário.");
                  return result.blocked ? `${user.name} foi removido e o login bloqueado (a conta tem histórico vinculado).` : `${user.name} foi excluído.`;
                });
              }}><Trash2 size={16} /></button>
            </>)}</td>
        </tr>;
      })}</tbody>
    </table></div>}
    <h3>Novo usuário da equipe</h3>
    {blocked ? <p className="muted">Reative o contrato para criar usuários.</p>
      : full ? <p className="muted">Limite do contrato atingido. Aumente o limite de usuários no contrato para liberar mais acessos.</p>
      : <form onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void run(async () => {
          const created = await invokeManageUsers<{ username: string }>({
            name: String(fields.get("name")).trim(), role: fields.get("role"), password: fields.get("password"),
            requestId: requestId.current, companyId: company.id,
          }, "Não foi possível confirmar o cadastro. Atualize a lista antes de tentar novamente.");
          form.reset(); renew();
          return `Usuário criado: ${created.username}. Informe o login e a senha inicial em um canal privado.`;
        });
      }}>
        <div className="form-grid">
          <label className="field">Nome completo<input name="name" required maxLength={100} disabled={busy} onChange={renew} /></label>
          <label className="field">Nível<select name="role" defaultValue={users.some((user) => user.role === "owner") ? "technician" : "owner"} disabled={busy} onChange={renew}>
            <option value="owner">Master</option><option value="admin">Administrativo</option><option value="technician">Técnico</option>
          </select></label>
          <label className="field">Senha inicial (somente números, mínimo 4)<input name="password" type="password" inputMode="numeric" pattern={passwordPinPattern}
            required minLength={4} maxLength={20} autoComplete="new-password" disabled={busy} onChange={renew} /></label>
        </div>
        <button className="button primary" disabled={busy || loading}><Plus size={15} />{busy ? "Criando…" : "Criar usuário"}</button>
      </form>}
  </section>;
}
