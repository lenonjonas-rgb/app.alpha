import { z } from "zod";
import { defaultQuestionnaires, equipmentDisplayCode, localDay, nextDocumentCode, orderDetailsSchema, validateDatabase } from "./domain";
import type { Database, Order } from "./domain";

export const serviceRequestStatuses = ["Aberto", "Em análise", "OS gerada", "Recusado"] as const;
export type ServiceRequestStatus = typeof serviceRequestStatuses[number];

export const serviceRequestSchema = z.object({
  id: z.string(),
  // Servidores ainda sem a migration de numeração não enviam o campo.
  number: z.number().int().positive().nullish().transform((value) => value ?? undefined),
  clientId: z.string(),
  equipmentId: z.string(),
  equipmentName: z.string().nullable().transform((value) => value ?? ""),
  description: z.string(),
  requesterName: z.string().nullable().transform((value) => value ?? ""),
  status: z.enum(serviceRequestStatuses),
  orderId: z.string().nullable(),
  response: z.string().nullable().transform((value) => value ?? ""),
  createdAt: z.string(),
  updatedAt: z.string(),
  finishedAt: z.string().nullish().transform((value) => value ?? null),
  orderCode: z.string().nullable().optional(),
  orderSituation: z.string().nullable().optional(),
});
export type ServiceRequest = z.infer<typeof serviceRequestSchema>;
export const serviceRequestListSchema = z.array(serviceRequestSchema);
// Servidores ainda sem a migration de numeração não enviam o campo.
const positiveNumber = z.number().int().positive().nullish().transform((value) => value ?? undefined);

export const publicEquipmentSchema = z.object({
  company: z.string(),
  equipment: z.object({
    id: z.string(), name: z.string(), category: z.string(), brand: z.string(), model: z.string(),
    serial: z.string(), assetCode: z.string(), number: positiveNumber, clientName: z.string().nullable(),
  }),
  history: z.array(z.object({
    id: z.string().nullish().transform((value) => value ?? null), code: z.string().nullable(), date: z.string().nullable(), type: z.string().nullable(),
    situation: z.string().nullable(), technician: z.string().nullable(),
  })),
  canOpenRequest: z.boolean(),
  requests: serviceRequestListSchema,
});
export type PublicEquipment = z.infer<typeof publicEquipmentSchema>;

export const clientPortalSchema = z.object({
  companyId: z.string(),
  company: z.string(),
  name: z.string(),
  clientName: z.string().nullable(),
  equipment: z.array(z.object({
    id: z.string(), name: z.string(), category: z.string(), brand: z.string(), model: z.string(),
    serial: z.string(), assetCode: z.string(), number: positiveNumber, lastService: z.string().nullable(),
  })),
  requests: serviceRequestListSchema,
});
export type ClientPortalData = z.infer<typeof clientPortalSchema>;

export const publicOrderSchema = z.object({
  id: z.string(), code: z.string().nullable(), date: z.string().nullable(), type: z.string().nullable(),
  situation: z.string().nullable(), technician: z.string().nullable(), report: z.string(),
  images: z.array(z.object({ id: z.string(), name: z.string(), data: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/) })),
});
export type PublicOrder = z.infer<typeof publicOrderSchema>;

export const formatServiceRequestNumber = (request: Pick<ServiceRequest, "number">) =>
  request.number ? `CH-${String(request.number).padStart(4, "0")}` : "Chamado";

/** Situação exibida ao cliente: chamado com OS finalizada aparece como Finalizado. */
export const serviceRequestStatusLabel = (request: Pick<ServiceRequest, "status" | "finishedAt">) =>
  request.status === "OS gerada" && request.finishedAt ? "Finalizado" : request.status;

export function serviceRequestDuration(request: Pick<ServiceRequest, "createdAt" | "finishedAt">) {
  if (!request.finishedAt) return null;
  const duration = Date.parse(request.finishedAt) - Date.parse(request.createdAt);
  return Number.isFinite(duration) ? Math.max(0, duration) : null;
}

/** TMA: média do tempo entre abertura e finalização dos chamados finalizados. */
export function averageServiceTime(requests: Pick<ServiceRequest, "createdAt" | "finishedAt">[]) {
  const durations = requests.map(serviceRequestDuration).filter((value) => value !== null);
  return durations.length ? { average: durations.reduce((sum, value) => sum + value, 0) / durations.length, count: durations.length } : null;
}

export function formatDuration(milliseconds: number) {
  const minutes = Math.round(milliseconds / 60000);
  if (minutes < 60) return `${minutes} min`;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days && `${days} d`, hours && `${hours} h`, !days && rest && `${rest} min`].filter(Boolean).join(" ");
}

export function displayDateTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/**
 * Cria a OS do chamado usando o id do chamado como id da OS: se o vínculo no servidor falhar,
 * uma nova tentativa reaproveita a mesma OS em vez de duplicá-la.
 */
export function addServiceRequestOrder(data: Database, request: ServiceRequest): Database {
  if (data.orders.some((order) => order.id === request.id)) return data;
  const client = data.clients.find((item) => item.id === request.clientId);
  if (!client) throw new Error("A academia deste chamado não está mais cadastrada.");
  const equipment = data.equipment.find((item) => item.id === request.equipmentId);
  const at = new Date().toISOString();
  const name = equipment?.name || request.equipmentName || "equipamento";
  const order: Order = {
    id: request.id,
    code: nextDocumentCode(data, "OS"),
    clientId: client.id,
    equipmentId: equipment && equipment.clientId === client.id ? equipment.id : "",
    title: `${request.number ? `Chamado ${formatServiceRequestNumber(request)}` : "Chamado"} · ${name}`.slice(0, 160),
    technician: data.settings.technician,
    technicianUserId: "",
    date: localDay(),
    time: "09:00",
    duration: 60,
    type: "Corretiva",
    priority: "Media",
    status: "Aberta",
    details: orderDetailsSchema.parse({ createdAt: at, ...defaultQuestionnaires(data, "Corretiva") }),
    notes: [`${request.number ? `Chamado ${formatServiceRequestNumber(request)}` : "Chamado"} aberto por ${request.requesterName || "usuário da academia"} em ${displayDateTime(request.createdAt)}.`,
      `Equipamento: ${name}${equipment ? ` (${equipmentDisplayCode(equipment)})` : ""}`,
      request.description].join("\n\n").slice(0, 5000),
    history: [{ id: crypto.randomUUID(), at, description: `Criada pelo chamado da academia aberto em ${displayDateTime(request.createdAt)}` }],
  };
  return validateDatabase({ ...data, orders: [...data.orders, order] });
}
