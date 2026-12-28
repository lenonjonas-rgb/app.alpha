import { describe, expect, it } from "vitest";
import type { MaintenanceContract } from "./domain";
import { buildNotifications, maintenanceNotificationKey, requestNotificationKey, unreadNotifications, visibleNotifications } from "./notifications";
import type { ServiceRequest } from "./serviceRequests";

const contract = { id: "ct1", name: "contrato Iris", clientId: "c1", equipmentIds: [] } as unknown as MaintenanceContract;
const request = (id: string, status: ServiceRequest["status"]): ServiceRequest => ({
  id, number: 12, clientId: "c1", equipmentId: "e1", equipmentName: "Esteira", description: "Parou de ligar", requesterName: "",
  status, orderId: null, response: "", createdAt: "2026-12-28T10:00:00Z", updatedAt: "2026-12-28T10:00:00Z", finishedAt: null, photoCount: 0,
});
const names = { client: () => "RESIDENCIAL IRIS", equipment: (item: ServiceRequest) => item.equipmentName };
const display = (date: string) => date.split("-").reverse().join("/");

describe("notificações do sininho", () => {
  it("junta chamados pendentes e visitas de manutenção a agendar", () => {
    const list = buildNotifications([{ contract, date: "2026-11-29", daysUntil: -29 }, { contract, date: "2026-12-29", daysUntil: 1 }],
      [request("r1", "Aberto"), request("r2", "Em análise"), request("r3", "OS gerada"), request("r4", "Recusado")], names, display);
    expect(list.map((item) => item.key)).toEqual([
      maintenanceNotificationKey("ct1", "2026-12-29"), requestNotificationKey("r1"), requestNotificationKey("r2"),
      maintenanceNotificationKey("ct1", "2026-11-29"),
    ]);
    expect(list[1]).toMatchObject({ kind: "request", title: "Novo chamado CH-0012 · RESIDENCIAL IRIS", urgent: true });
    expect(list[3]).toMatchObject({ detail: "RESIDENCIAL IRIS · visita 29/11/2026 · 29 dia(s) atrasada", urgent: true });
    expect(list[0].detail).toContain("em 1 dia(s)");
  });

  it("esconde as excluídas e conta só as não lidas", () => {
    const list = buildNotifications([], [request("r1", "Aberto"), request("r2", "Aberto"), request("r3", "Aberto")], names, display);
    const states = { [requestNotificationKey("r1")]: { readAt: "x" }, [requestNotificationKey("r2")]: { readAt: "x", dismissedAt: "y" } };
    expect(visibleNotifications(list, states).map((item) => item.key)).toEqual([requestNotificationKey("r1"), requestNotificationKey("r3")]);
    expect(unreadNotifications(list, states).map((item) => item.key)).toEqual([requestNotificationKey("r3")]);
  });
});
