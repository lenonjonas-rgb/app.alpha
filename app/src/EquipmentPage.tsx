import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./TechnicianApp.css";
import { displayDate, equipmentDisplayCode, equipmentExtraCode } from "./domain";
import { PortalLogin } from "./PortalLogin";
import { signOutPortal, usePortalSession } from "./portalSession";
import { displayDateTime, publicEquipmentSchema, serviceRequestSchema } from "./serviceRequests";
import type { PublicEquipment } from "./serviceRequests";
import { supabase } from "./supabase";
import { errorMessage } from "./useDatabase";

export default function EquipmentPage({ companyId, equipmentId }: { companyId: string; equipmentId: string }) {
  const { ready, session } = usePortalSession();
  const [page, setPage] = useState<PublicEquipment | null>(null);
  const [loadError, setLoadError] = useState("");
  const [opening, setOpening] = useState(false);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const userId = session?.user.id ?? null;

  const load = useCallback(async () => {
    if (!supabase) { setLoadError("Configuração Supabase ausente."); return; }
    const result = await supabase.rpc("public_equipment", { p_company: companyId, p_equipment: equipmentId });
    if (result.error) throw result.error;
    if (result.data === null) throw new Error("Equipamento não encontrado. Confira a etiqueta com a assistência técnica.");
    setPage(publicEquipmentSchema.parse(result.data));
  }, [companyId, equipmentId]);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoadError("");
      await load();
    }).catch((cause) => { if (active) setLoadError(errorMessage(cause)); });
    return () => { active = false; };
  }, [ready, userId, load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await supabase.rpc("open_service_request", { p_company: companyId, p_equipment: equipmentId, p_description: description });
      if (result.error) throw result.error;
      serviceRequestSchema.parse(result.data);
      setDescription(""); setOpening(false);
      setNotice("Chamado aberto. A assistência técnica foi avisada e acompanhará por aqui.");
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  if (loadError) return <main className="tech-app"><Logo />
    <p role="alert" className="tech-error">{loadError}</p>
    <button onClick={() => location.reload()}>Tentar novamente</button></main>;
  if (!page) return <main className="tech-app"><Logo /><p role="status">Carregando equipamento…</p></main>;
  const { equipment } = page;
  return <main className="tech-app equipment-page">
    <Logo />
    <small>{page.company}</small>
    <h1>{equipment.name}</h1>
    <section className="tech-panel" aria-label="Dados do equipamento">
      <p><strong>Código:</strong> {equipmentDisplayCode(equipment) || "—"}{equipmentExtraCode(equipment) && ` · ${equipmentExtraCode(equipment)}`}</p>
      {(equipment.brand || equipment.model) && <p><strong>Marca / modelo:</strong> {[equipment.brand, equipment.model].filter(Boolean).join(" · ")}</p>}
      {equipment.category && <p><strong>Categoria:</strong> {equipment.category}</p>}
      {equipment.clientName && <p><strong>Local:</strong> {equipment.clientName}</p>}
    </section>

    <section className="tech-panel" aria-label="Chamado">
      <h2>Abrir chamado</h2>
      {notice && <p role="status" className="tech-success">{notice}</p>}
      {error && <p role="alert" className="tech-error">{error}</p>}
      {!session && <PortalLogin intro="Para abrir um chamado deste equipamento, entre com o usuário da academia." />}
      {session && !page.canOpenRequest && <>
        <p>Este usuário não tem acesso aos chamados deste equipamento.</p>
        <button onClick={() => void signOutPortal()}>Entrar com outro usuário</button>
      </>}
      {session && page.canOpenRequest && (opening
        ? <form onSubmit={submit}>
          <label>Descreva o problema
            <textarea rows={5} minLength={5} maxLength={2000} required value={description}
              onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: esteira desligando sozinha após 10 minutos de uso." />
          </label>
          <div className="tech-actions">
            <button disabled={busy}>{busy ? "Enviando…" : "Enviar chamado"}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setOpening(false)}>Cancelar</button>
          </div>
        </form>
        : <div className="tech-actions">
          <button onClick={() => { setOpening(true); setNotice(""); }}>Abrir chamado</button>
          <a href="?cliente=1">Meus equipamentos</a>
          <button className="secondary" onClick={() => void signOutPortal()}>Sair</button>
        </div>)}
      {page.requests.length > 0 && <>
        <h3>Chamados deste equipamento</h3>
        <div className="tech-list">{page.requests.map((request) => <article key={request.id} className="tech-request">
          <span className="tech-status">{request.status}</span>
          <p>{request.description}</p>
          <small>Aberto em {displayDateTime(request.createdAt)} por {request.requesterName}
            {request.orderCode ? ` · ${request.orderCode} (${request.orderSituation ?? ""})` : ""}</small>
          {request.response && <small><strong>Resposta:</strong> {request.response}</small>}
        </article>)}</div>
      </>}
    </section>

    <section className="tech-panel" aria-label="Histórico de manutenção">
      <h2>Histórico de manutenção</h2>
      {!page.history.length && <p>Nenhuma manutenção registrada para este equipamento.</p>}
      <div className="tech-list">{page.history.map((item, index) => <article key={`${item.code}-${index}`} className="tech-request">
        <strong>{item.date ? displayDate(item.date) : "Sem data"} · {item.type || "Atendimento"}</strong>
        <small>{[item.code, item.situation, item.technician && `Técnico: ${item.technician}`].filter(Boolean).join(" · ")}</small>
      </article>)}</div>
    </section>
  </main>;
}

function Logo() {
  return <header className="tech-header"><div className="tech-logo">ALPHA<span>TEC</span></div></header>;
}
