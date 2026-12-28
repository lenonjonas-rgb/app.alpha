import { useCallback, useEffect, useState } from "react";
import { equipmentDisplayCode } from "./domain";
import type { Database } from "./domain";
import { displayDateTime, formatServiceRequestNumber, serviceRequestListSchema, serviceRequestSchema, serviceRequestStatusLabel } from "./serviceRequests";
import type { ServiceRequest, ServiceRequestStatus } from "./serviceRequests";
import { ServiceRequestPhotos } from "./ServiceRequestList";
import { supabase } from "./supabase";
import { errorMessage } from "./useDatabase";

const filters = [["pending", "Pendentes"], ["OS gerada", "OS gerada"], ["Recusado", "Recusados"], ["all", "Todos"]] as const;

export default function ServiceRequestsPanel({ data, cloud, reloadVersion, onSuccess, onOpenOrder, onCreateOrder, onChanged }: {
  data: Database; cloud: boolean; reloadVersion: number; onSuccess: (message: string) => void; onOpenOrder: (id: string) => void;
  /** Abre o formulário de Nova OS preenchido com o chamado; o vínculo é feito depois de salvar. */
  onCreateOrder: (request: ServiceRequest) => void;
  /** Avisa o sininho que a situação de um chamado mudou. */
  onChanged?: () => void;
}) {
  const [requests, setRequests] = useState<ServiceRequest[] | null>(null);
  const [filter, setFilter] = useState<typeof filters[number][0]>("pending");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    const result = await supabase.rpc("list_service_requests");
    if (result.error) throw result.error;
    setRequests(serviceRequestListSchema.parse(result.data));
  }, []);
  useEffect(() => {
    if (!cloud) return;
    void Promise.resolve().then(load).catch((cause) => setError(errorMessage(cause)));
  }, [cloud, load, reloadVersion]);

  async function update(request: ServiceRequest, status: ServiceRequestStatus, orderId: string | null, response: string) {
    if (!supabase) return;
    const result = await supabase.rpc("update_service_request", { p_id: request.id, p_status: status, p_order_id: orderId, p_response: response });
    if (result.error) throw result.error;
    const saved = serviceRequestSchema.parse(result.data);
    setRequests((current) => current?.map((item) => item.id === saved.id ? saved : item) ?? null);
    onChanged?.();
  }
  async function run(request: ServiceRequest, action: () => Promise<void>) {
    setBusyId(request.id); setError("");
    try { await action(); } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusyId(""); }
  }
  const generateOrder = (request: ServiceRequest) => {
    const order = data.orders.find((item) => item.id === request.id);
    // OS já salva com o id do chamado (vínculo anterior falhou): só conclui o vínculo.
    if (order) void run(request, async () => {
      await update(request, "OS gerada", order.id, `Atendimento agendado na ${order.code}.`);
      onSuccess(`${order.code} vinculada ao chamado.`);
    });
    else {
      setError("");
      try { onCreateOrder(request); } catch (cause) { setError(errorMessage(cause)); }
    }
  };
  const refuse = (request: ServiceRequest) => {
    const response = window.prompt("Motivo da recusa (aparece para a academia):", request.response);
    if (response === null) return;
    if (!response.trim()) { setError("Informe o motivo da recusa."); return; }
    void run(request, () => update(request, "Recusado", null, response.trim()));
  };

  if (!cloud) return <section className="panel"><p>Os chamados das academias ficam disponíveis com a nuvem configurada.</p></section>;
  const visible = (requests ?? []).filter((request) => filter === "all" ? true
    : filter === "pending" ? request.status === "Aberto" || request.status === "Em análise" : request.status === filter);
  return <section className="panel service-requests">
    <div className="row-actions">
      {filters.map(([id, label]) => <button key={id} type="button" className={`button ${filter === id ? "primary" : "secondary"}`}
        onClick={() => setFilter(id)}>{label}{id === "pending" && requests ? ` (${requests.filter((item) => item.status === "Aberto" || item.status === "Em análise").length})` : ""}</button>)}
      <button type="button" className="button secondary" onClick={() => { setError(""); load().catch((cause) => setError(errorMessage(cause))); }}>Atualizar</button>
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    {!requests && !error && <p role="status">Carregando chamados…</p>}
    {requests && !visible.length && <p>Nenhum chamado nesta situação.</p>}
    {!!visible.length && <div className="table-scroll"><table>
      <thead><tr><th>Chamado</th><th>Aberto em</th><th>Academia</th><th>Equipamento</th><th>Problema relatado</th><th>Situação</th><th>Ações</th></tr></thead>
      <tbody>{visible.map((request) => {
        const equipment = data.equipment.find((item) => item.id === request.equipmentId);
        const busy = busyId === request.id;
        return <tr key={request.id}>
          <td><strong>{formatServiceRequestNumber(request)}</strong></td>
          <td>{displayDateTime(request.createdAt)}<br /><small>{request.requesterName}</small></td>
          <td>{data.clients.find((client) => client.id === request.clientId)?.name ?? "Cliente removido"}</td>
          <td>{equipment?.name ?? request.equipmentName}<br /><small className="equipment-code">{equipment ? equipmentDisplayCode(equipment) : ""}</small></td>
          <td className="preserve-lines">{request.description}{request.response && <><br /><small>Resposta: {request.response}</small></>}
            {request.photoCount > 0 && <details className="request-photos"><summary>{request.photoCount} foto(s)</summary>
              <ServiceRequestPhotos request={request} canView /></details>}</td>
          <td>{serviceRequestStatusLabel(request)}{request.orderCode && <><br /><small>{request.orderCode} · {request.orderSituation}</small></>}</td>
          <td><div className="row-actions">
            {request.orderId && <button type="button" className="text-button" onClick={() => onOpenOrder(request.orderId!)}>Abrir OS</button>}
            {request.status === "Aberto" && <button type="button" className="text-button" disabled={busy}
              onClick={() => void run(request, () => update(request, "Em análise", null, request.response))}>Em análise</button>}
            {(request.status === "Aberto" || request.status === "Em análise") && <>
              <button type="button" className="text-button" disabled={busy} onClick={() => generateOrder(request)}>{busy ? "Salvando…" : "Gerar OS"}</button>
              <button type="button" className="text-button" disabled={busy} onClick={() => refuse(request)}>Recusar</button>
            </>}
            {request.status === "Recusado" && <button type="button" className="text-button" disabled={busy}
              onClick={() => void run(request, () => update(request, "Em análise", null, ""))}>Reabrir</button>}
          </div></td>
        </tr>;
      })}</tbody>
    </table></div>}
  </section>;
}
