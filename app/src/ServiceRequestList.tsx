import { useEffect, useState } from "react";
import { prepareAttachment } from "./mobile";
import {
  averageServiceTime, displayDateTime, formatDuration, formatServiceRequestNumber, loadServiceRequestPhotos, serviceRequestDuration, serviceRequestStatusLabel,
} from "./serviceRequests";
import type { ServiceRequest, ServiceRequestPhoto } from "./serviceRequests";
import { errorMessage } from "./useDatabase";

export const maxServiceRequestPhotos = 3;
export type PickedPhoto = { name: string; data: string };

/** Fotos opcionais do chamado: até 3 imagens, reduzidas para no máximo 500 KB cada. */
export function ServiceRequestPhotoPicker({ photos, onChange, disabled }: { photos: PickedPhoto[]; onChange: (photos: PickedPhoto[]) => void; disabled?: boolean }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function add(files: FileList | null) {
    if (!files?.length) return;
    setError(""); setBusy(true);
    try {
      const picked = [...photos];
      for (const file of [...files]) {
        if (picked.length >= maxServiceRequestPhotos) throw new Error(`Envie no máximo ${maxServiceRequestPhotos} fotos.`);
        if (!file.type.startsWith("image/")) throw new Error("Envie apenas fotos (JPG, PNG ou WebP).");
        const attachment = await prepareAttachment(file);
        picked.push({ name: attachment.name, data: attachment.data });
      }
      onChange(picked);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <div className="tech-photos">
    <label>Fotos (opcional, até {maxServiceRequestPhotos})
      <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple
        disabled={disabled || busy || photos.length >= maxServiceRequestPhotos}
        onChange={(event) => { void add(event.target.files); event.target.value = ""; }} />
    </label>
    {busy && <p role="status">Preparando foto…</p>}
    {error && <p role="alert" className="tech-error">{error}</p>}
    {photos.length > 0 && <div className="tech-images">{photos.map((photo, index) =>
      <figure key={`${photo.name}-${index}`}>
        <img src={photo.data} alt={photo.name} />
        <button type="button" className="secondary" disabled={disabled} onClick={() => onChange(photos.filter((_, item) => item !== index))}>Remover</button>
      </figure>)}</div>}
  </div>;
}

export function ServiceRequestPhotos({ request, canView }: { request: Pick<ServiceRequest, "id" | "photoCount">; canView: boolean }) {
  const [photos, setPhotos] = useState<ServiceRequestPhoto[] | string | null>(null);
  const shouldLoad = canView && request.photoCount > 0;
  useEffect(() => {
    if (!shouldLoad) return;
    let active = true;
    loadServiceRequestPhotos(request.id).then(
      (loaded) => { if (active) setPhotos(loaded); },
      (cause) => { if (active) setPhotos(errorMessage(cause)); });
    return () => { active = false; };
  }, [request.id, shouldLoad]);
  if (!request.photoCount) return null;
  if (!canView) return <p><strong>Fotos:</strong> {request.photoCount} foto(s) enviada(s) pela academia.</p>;
  return <div>
    <p><strong>Fotos enviadas:</strong></p>
    {typeof photos === "string" ? <p role="alert" className="tech-error">{photos}</p>
      : !photos ? <p role="status">Carregando fotos…</p>
      : <div className="tech-images">{photos.map((photo) =>
        <a key={photo.id} href={photo.data} target="_blank" rel="noreferrer"><img src={photo.data} alt={photo.name} /></a>)}</div>}
  </div>;
}

/** Lista de chamados com número clicável (motivo, abertura, finalização e tempo) e o TMA dos finalizados. */
export function ServiceRequestList({ requests, openId, onToggle, title = "Chamados deste equipamento", showEquipment = false, canViewPhotos = true }: {
  requests: ServiceRequest[]; openId: string | null; onToggle: (id: string) => void; title?: string; showEquipment?: boolean; canViewPhotos?: boolean;
}) {
  const tma = averageServiceTime(requests);
  return <>
    {title && <h3>{title}</h3>}
    <p className="tech-tma"><strong>TMA (tempo médio de atendimento):</strong> {tma
      ? `${formatDuration(tma.average)} · ${tma.count} chamado(s) finalizado(s)` : "nenhum chamado finalizado ainda"}</p>
    <div className="tech-list">{requests.map((request) => {
      const duration = serviceRequestDuration(request);
      return <article key={request.id} className="tech-request">
        <div className="tech-request-head">
          <button type="button" className="link-button" aria-expanded={openId === request.id} onClick={() => onToggle(request.id)}>
            {formatServiceRequestNumber(request)}</button>
          {showEquipment && <small>{request.equipmentName}</small>}
          <span className="tech-status">{serviceRequestStatusLabel(request)}</span>
        </div>
        {openId === request.id && <div className="tech-detail">
          <p><strong>Motivo:</strong> {request.description}</p>
          <ServiceRequestPhotos request={request} canView={canViewPhotos} />
          <p><strong>Abertura:</strong> {displayDateTime(request.createdAt)}{request.requesterName ? ` · ${request.requesterName}` : ""}</p>
          <p><strong>Finalização:</strong> {request.finishedAt ? displayDateTime(request.finishedAt) : "Ainda não finalizado"}</p>
          {duration !== null && <p><strong>Tempo de atendimento:</strong> {formatDuration(duration)}</p>}
          {request.orderCode && <p><strong>OS:</strong> {request.orderCode}{request.orderSituation ? ` (${request.orderSituation})` : ""}</p>}
          {request.response && <p><strong>Resposta:</strong> {request.response}</p>}
        </div>}
      </article>;
    })}</div>
  </>;
}
