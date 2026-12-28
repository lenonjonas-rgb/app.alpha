import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./TechnicianApp.css";
import { displayDate, equipmentDisplayCode, equipmentExtraCode, formatClientEquipmentNumber } from "./domain";
import { PortalLogin } from "./PortalLogin";
import { signOutPortal, usePortalSession } from "./portalSession";
import { clientPortalSchema, serviceRequestSchema } from "./serviceRequests";
import type { ClientPortalData } from "./serviceRequests";
import { ServiceRequestList, ServiceRequestPhotoPicker } from "./ServiceRequestList";
import type { PickedPhoto } from "./ServiceRequestList";
import { supabase } from "./supabase";
import { equipmentPageUrl } from "./userAccess";
import { errorMessage } from "./useDatabase";
import { assertCompanyAccess } from "./platform";

export default function ClientPortal() {
  const { ready, session } = usePortalSession();
  const [data, setData] = useState<ClientPortalData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [requestFor, setRequestFor] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const userId = session?.user.id ?? null;

  const load = useCallback(async () => {
    if (!supabase) return;
    const result = await supabase.rpc("client_portal_data");
    if (result.error) {
      // Equipe interna que abrir este endereço volta ao painel correspondente ao seu nível.
      if (result.error.code === "42501") { location.replace(location.pathname); return; }
      throw result.error;
    }
    await assertCompanyAccess(supabase);
    setData(clientPortalSchema.parse(result.data));
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoadError("");
      if (!userId) { setData(null); return; }
      await load();
    }).catch((cause) => { if (active) setLoadError(errorMessage(cause)); });
    return () => { active = false; };
  }, [userId, load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !data || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await supabase.rpc("open_service_request", { p_company: data.companyId, p_equipment: requestFor, p_description: description,
        ...(photos.length ? { p_photos: photos } : {}) });
      if (result.error) throw result.error;
      serviceRequestSchema.parse(result.data);
      setDescription(""); setPhotos([]); setRequestFor("");
      setNotice("Chamado aberto. Acompanhe a situação abaixo.");
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  const header = <header className="tech-header">
    <div className="tech-logo">ALPHA<span>TEC</span></div>
    {session && <button className="tech-icon" onClick={() => void signOutPortal()}>Sair</button>}
  </header>;
  if (!ready) return <main className="tech-app">{header}<p role="status">Carregando…</p></main>;
  if (!session) return <main className="tech-app tech-login">{header}<h1>Portal da academia</h1>
    <PortalLogin intro="Entre com o usuário fornecido pela assistência técnica para acompanhar seus equipamentos e chamados." /></main>;
  if (loadError) return <main className="tech-app">{header}<p role="alert" className="tech-error">{loadError}</p>
    <button onClick={() => location.reload()}>Tentar novamente</button></main>;
  if (!data) return <main className="tech-app">{header}<p role="status">Carregando seus equipamentos…</p></main>;
  const selected = data.equipment.find((item) => item.id === requestFor);
  return <main className="tech-app client-portal">
    {header}
    <small>{data.company}</small>
    <h1>{data.clientName ?? "Academia"}</h1>
    <p className="tech-muted">Olá, {data.name}. Para abrir um chamado, aponte a câmera do celular para o QR code do equipamento ou escolha-o abaixo.</p>
    {notice && <p role="status" className="tech-success">{notice}</p>}
    {selected && <form className="tech-panel" onSubmit={submit}>
      <h2>Chamado · {selected.name}</h2>
      {error && <p role="alert" className="tech-error">{error}</p>}
      <label>Descreva o problema
        <textarea rows={5} minLength={5} maxLength={2000} required value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>
      <ServiceRequestPhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
      <div className="tech-actions">
        <button disabled={busy}>{busy ? "Enviando…" : "Enviar chamado"}</button>
        <button type="button" disabled={busy} onClick={() => { setRequestFor(""); setPhotos([]); setError(""); }}>Cancelar</button>
      </div>
    </form>}

    <section className="tech-panel" aria-label="Chamados">
      <h2>Chamados</h2>
      {!data.requests.length && <p>Nenhum chamado aberto.</p>}
      {data.requests.length > 0 && <ServiceRequestList requests={data.requests} title="" showEquipment openId={requestId}
        onToggle={(id) => setRequestId(requestId === id ? null : id)} />}
    </section>

    <section className="tech-panel" aria-label="Equipamentos">
      <h2>Equipamentos · {data.equipment.length}</h2>
      {!data.equipment.length && <p>Nenhum equipamento vinculado à academia.</p>}
      <div className="tech-list">{data.equipment.toSorted((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity)).map((item) => <article key={item.id} className="tech-request">
        <strong>{item.number ? `${formatClientEquipmentNumber(item.number)} · ${item.name}` : item.name}</strong>
        <small>{[item.number ? "" : equipmentDisplayCode(item), equipmentExtraCode(item), [item.brand, item.model].filter(Boolean).join(" "), item.category].filter(Boolean).join(" · ")}</small>
        <small>Última manutenção: {item.lastService ? displayDate(item.lastService) : "nenhuma registrada"}</small>
        <div className="tech-actions">
          <button onClick={() => { setRequestFor(item.id); setNotice(""); setError(""); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Abrir chamado</button>
          <a href={equipmentPageUrl(location.origin, data.companyId, item.id)}>Histórico</a>
        </div>
      </article>)}</div>
    </section>
  </main>;
}
