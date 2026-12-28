import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import "./TechnicianApp.css";
import { displayDate, equipmentDisplayCode, equipmentExtraCode } from "./domain";
import { signOutPortal, usePortalSession } from "./portalSession";
import { displayDateTime, openServiceRequestAsClient, publicAnswerText, publicEquipmentSchema, publicOrderSchema } from "./serviceRequests";
import type { PublicEquipment, PublicOrder } from "./serviceRequests";
import { ServiceRequestList, ServiceRequestPhotoPicker } from "./ServiceRequestList";
import type { PickedPhoto } from "./ServiceRequestList";
import { createIsolatedClient, supabase } from "./supabase";
import { errorMessage } from "./useDatabase";

export default function EquipmentPage({ companyId, equipmentId }: { companyId: string; equipmentId: string }) {
  const { ready, session } = usePortalSession();
  const [page, setPage] = useState<PublicEquipment | null>(null);
  const [loadError, setLoadError] = useState("");
  const [opening, setOpening] = useState(false);
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const userId = session?.user.id ?? null;
  const [requestId, setRequestId] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orders, setOrders] = useState<Record<string, PublicOrder | string>>({});

  async function toggleOrder(id: string) {
    if (orderId === id) { setOrderId(null); return; }
    setOrderId(id);
    if (orders[id] && typeof orders[id] !== "string") return;
    try {
      if (!supabase) throw new Error("Configuração Supabase ausente.");
      const result = await supabase.rpc("public_equipment_order", { p_company: companyId, p_equipment: equipmentId, p_order: id });
      if (result.error) throw result.error;
      if (result.data === null) throw new Error("OS não encontrada.");
      const order = publicOrderSchema.parse(result.data);
      setOrders((current) => ({ ...current, [id]: order }));
    } catch (cause) { setOrders((current) => ({ ...current, [id]: errorMessage(cause) })); }
  }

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
    const form = new FormData(event.currentTarget as HTMLFormElement);
    setBusy(true); setError(""); setNotice("");
    try {
      const client = createIsolatedClient();
      if (!client) throw new Error("Configuração Supabase ausente.");
      await openServiceRequestAsClient(client, { companyId, equipmentId, description, photos,
        login: String(form.get("login")), password: String(form.get("password")) });
      setDescription(""); setPhotos([]); setOpening(false);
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
      {opening
        ? <form onSubmit={submit}>
          <label>Descreva o problema
            <textarea rows={5} minLength={5} maxLength={2000} required value={description}
              onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: esteira desligando sozinha após 10 minutos de uso." />
          </label>
          <ServiceRequestPhotoPicker photos={photos} onChange={setPhotos} disabled={busy} />
          <p>Para enviar, confirme o usuário e a senha da academia.</p>
          <label>Usuário<input name="login" type="text" placeholder="academia.aupha" autoComplete="off" required disabled={busy} /></label>
          <label>Senha<input name="password" type="password" autoComplete="off" required disabled={busy} /></label>
          <div className="tech-actions">
            <button disabled={busy}>{busy ? "Enviando…" : "Enviar chamado"}</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setOpening(false)}>Cancelar</button>
          </div>
        </form>
        : <div className="tech-actions">
          <button onClick={() => { setOpening(true); setNotice(""); }}>Abrir chamado</button>
          <a href="?cliente=1">Meus equipamentos</a>
          {session && <button className="secondary" onClick={() => void signOutPortal()}>Sair</button>}
        </div>}
      {page.requests.length > 0 && <ServiceRequestList requests={page.requests} openId={requestId} canViewPhotos={page.canOpenRequest}
        onToggle={(id) => setRequestId(requestId === id ? null : id)} />}
    </section>

    <section className="tech-panel" aria-label="Histórico de manutenção">
      <h2>Histórico de manutenção</h2>
      {!page.history.length && <p>Nenhuma manutenção registrada para este equipamento.</p>}
      <div className="tech-list">{page.history.map((item, index) => {
        const order = item.id ? orders[item.id] : undefined;
        return <article key={`${item.id ?? item.code}-${index}`} className="tech-request">
          {item.id
            ? <button type="button" className="link-button" aria-expanded={orderId === item.id} onClick={() => void toggleOrder(item.id!)}>{item.code || "OS"}</button>
            : <strong>{item.code || "OS"}</strong>}
          <small>{[item.date ? displayDate(item.date) : "Sem data", item.type, item.situation].filter(Boolean).join(" · ")}</small>
          {item.id && orderId === item.id && <div className="tech-detail">
            {!order && <p role="status">Carregando relatório…</p>}
            {typeof order === "string" && <p role="alert" className="tech-error">{order}</p>}
            {order && typeof order !== "string" && <OrderReport order={order} />}
          </div>}
        </article>;
      })}</div>
    </section>  </main>;
}

function Image({ image }: { image: PublicOrder["images"][number] }) {
  return <a href={image.data} target="_blank" rel="noreferrer"><img src={image.data} alt={image.name} /></a>;
}

/** Tudo o que o técnico registrou no atendimento: horários, questionários/check list, peças, relatório e fotos. */
function OrderReport({ order }: { order: PublicOrder }) {
  const imageById = new Map(order.images.map((image) => [image.id, image]));
  const shown = new Set<string>();
  const checklists = order.checklists.map((checklist) => ({ ...checklist, questions: checklist.questions.map((question) => {
    const photos = [question.kind === "Foto" && typeof question.answer === "string" ? imageById.get(question.answer) : undefined,
      question.justificationPhotoId ? imageById.get(question.justificationPhotoId) : undefined].filter((image) => image !== undefined);
    photos.forEach((image) => shown.add(image.id));
    return { question, photos, text: publicAnswerText(question, order.images) };
  }) }));
  const otherImages = order.images.filter((image) => !shown.has(image.id));
  return <>
    {order.technician && <p><strong>Técnico:</strong> {order.technician}</p>}
    {order.startedAt && <p><strong>Início do atendimento:</strong> {displayDateTime(order.startedAt)}</p>}
    {order.finishedAt && <p><strong>Fim do atendimento:</strong> {displayDateTime(order.finishedAt)}</p>}
    {checklists.map((checklist, index) => <div key={checklist.id ?? index} className="tech-checklist">
      <p><strong>{checklist.title || "Questionário"}</strong></p>
      <ul>{checklist.questions.map(({ question, photos, text }, item) => <li key={question.id ?? item}>
        <span>{question.label}</span>: <strong>{question.kind === "Foto" && photos.length ? "" : text || "—"}</strong>
        {question.justification.trim() && <div><small>Justificativa: {question.justification.trim()}</small></div>}
        {photos.length > 0 && <div className="tech-images">{photos.map((image) => <Image key={image.id} image={image} />)}</div>}
      </li>)}</ul>
    </div>)}
    {order.items.length > 0 && <>
      <p><strong>Peças e serviços:</strong></p>
      <ul>{order.items.map((item, index) => <li key={index}>{item.quantity ?? 1} × {item.name}</li>)}</ul>
    </>}
    <p><strong>Relatório do atendimento:</strong></p>
    <p className="tech-report">{order.report.trim() || "Nenhum relatório registrado."}</p>
    {otherImages.length > 0 && <>
      <p><strong>Fotos e anexos do atendimento:</strong></p>
      <div className="tech-images">{otherImages.map((image) => <Image key={image.id} image={image} />)}</div>
    </>}
  </>;
}

function Logo() {
  return <header className="tech-header"><div className="tech-logo">ALPHA<span>TEC</span></div></header>;
}
