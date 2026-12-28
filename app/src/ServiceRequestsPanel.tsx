import { useCallback, useEffect, useState } from "react";
import { equipmentDisplayCode } from "./domain";
import type { Database } from "./domain";
import { addServiceRequestOrder, displayDateTime, formatServiceRequestNumber, serviceRequestListSchema, serviceRequestSchema, serviceRequestStatusLabel } from "./serviceRequests";
import type { ServiceRequest, ServiceRequestStatus } from "./serviceRequests";
import { supabase } from "./supabase";
import { errorMessage } from "./useDatabase";

type Commit = (update: Database | ((current: Database) => Database)) => void | Promise<void>;
const filters = [["pending", "Pendentes"], ["OS gerada", "OS gerada"], ["Recusado", "Recusados"], ["all", "Todos"]] as const;

export default function ServiceRequestsPanel({ data, commit, cloud, onSuccess, onOpenOrder }: {
  data: Database; commit: Commit; cloud: boolean; onSuccess: (message: string) => void; onOpenOrder: (id: string) => void;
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
  }, [cloud, load]);

  async function update(request: ServiceRequest, status: ServiceRequestStatus, orderId: string | null, response: string) {
    if (!supabase) return;
    const result = await supabase.rpc("update_service_request", { p_id: request.id, p_status: status, p_order_id: orderId, p_response: response });
    if (result.error) throw result.error;
    const saved = serviceRequestSchema.parse(result.data);
    setRequests((current) => current?.map((item) => item.id === saved.id ? saved : item) ?? null);
  }
  async function run(request: ServiceRequest, action: () => Promise<void>) {
    setBusyId(request.id); setError("");
    try { await action(); } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusyId(""); }
  }
  const generateOrder = (request: ServiceRequest) => run(request, async () => {
    let code = "";
    await commit((current) => {
      const next = addServiceRequestOrder(current, request);
      code = next.orders.find((order) => order.id === request.id)?.code ?? "";
      return next;
    });
    await update(request, "OS gerada", request.id, `Atendimento agendado na ${code}.`);
    onSuccess(`${code} gerada a partir do chamado. Ajuste técnico, data e horário na OS.`);
  });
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
          <td className="preserve-lines">{request.description}{request.response && <><br /><small>Resposta: {request.response}</small></>}</td>
          <td>{serviceRequestStatusLabel(request)}{request.orderCode && <><br /><small>{request.orderCode} · {request.orderSituation}</small></>}</td>
          <td><div className="row-actions">
            {request.orderId && <button type="button" className="text-button" onClick={() => onOpenOrder(request.orderId!)}>Abrir OS</button>}
            {request.status === "Aberto" && <button type="button" className="text-button" disabled={busy}
              onClick={() => void run(request, () => update(request, "Em análise", null, request.response))}>Em análise</button>}
            {(request.status === "Aberto" || request.status === "Em análise") && <>
              <button type="button" className="text-button" disabled={busy} onClick={() => void generateOrder(request)}>{busy ? "Salvando…" : "Gerar OS"}</button>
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
