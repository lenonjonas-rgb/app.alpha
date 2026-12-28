import {
  averageServiceTime, displayDateTime, formatDuration, formatServiceRequestNumber, serviceRequestDuration, serviceRequestStatusLabel,
} from "./serviceRequests";
import type { ServiceRequest } from "./serviceRequests";

/** Lista de chamados com número clicável (motivo, abertura, finalização e tempo) e o TMA dos finalizados. */
export function ServiceRequestList({ requests, openId, onToggle, title = "Chamados deste equipamento", showEquipment = false }: {
  requests: ServiceRequest[]; openId: string | null; onToggle: (id: string) => void; title?: string; showEquipment?: boolean;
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
