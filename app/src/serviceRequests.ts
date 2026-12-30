import { z } from "zod";
import { equipmentDisplayCode } from "./domain";
import type { Database } from "./domain";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { loginEmail, signInWithPin } from "./userAccess";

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
  photoCount: z.number().int().nonnegative().nullish().transform((value) => value ?? 0),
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

const imageData = z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/);
// Campos do relatório completo: servidores ainda sem a migration não os enviam.
export const publicOrderSchema = z.object({
  id: z.string(), code: z.string().nullable(), date: z.string().nullable(), type: z.string().nullable(),
  situation: z.string().nullable(), technician: z.string().nullable(), report: z.string(),
  startedAt: z.string().nullish().transform((value) => value ?? null),
  finishedAt: z.string().nullish().transform((value) => value ?? null),
  checklists: z.array(z.object({
    id: z.string().nullable(), title: z.string().nullable(),
    questions: z.array(z.object({
      id: z.string().nullable(), label: z.string().nullable(), kind: z.string().nullable(),
      answer: z.union([z.string(), z.array(z.string())]).nullable(),
      justification: z.string().default(""), justificationPhotoId: z.string().default(""), signed: z.boolean().default(false),
    })),
  })).nullish().transform((value) => value ?? []),
  items: z.array(z.object({ name: z.string().nullable(), quantity: z.number().nullable() })).nullish().transform((value) => value ?? []),
  images: z.array(z.object({ id: z.string(), name: z.string(), data: imageData })),
});
export type PublicOrder = z.infer<typeof publicOrderSchema>;
export type PublicOrderQuestion = PublicOrder["checklists"][number]["questions"][number];

/** Resposta legível de uma pergunta do questionário no relatório público (mesmas regras da OS). */
export function publicAnswerText(question: PublicOrderQuestion, images: PublicOrder["images"]) {
  if (question.kind === "Assinatura") return question.signed ? "Assinado" : "";
  if (question.kind === "Foto") return images.some((image) => image.id === question.answer) ? "Foto anexada" : question.answer ? "Vídeo registrado no sistema" : "";
  if (Array.isArray(question.answer)) return question.answer.join("; ");
  const answer = question.answer ?? "";
  return ["Check", "Sim ou Não"].includes(question.kind ?? "") && answer === "Nao" ? "Não" : answer;
}

export const serviceRequestPhotosSchema = z.array(z.object({ id: z.string(), name: z.string(), mime: z.string(), size: z.number(), data: imageData, at: z.string() }));
export type ServiceRequestPhoto = z.infer<typeof serviceRequestPhotosSchema>[number];

/** Busca as fotos do chamado sob demanda (as listas só trazem a quantidade). */
export async function loadServiceRequestPhotos(id: string): Promise<ServiceRequestPhoto[]> {
  if (!supabase) throw new Error("Configuração Supabase ausente.");
  const result = await supabase.rpc("service_request_photos", { p_id: id });
  if (result.error) throw result.error;
  return serviceRequestPhotosSchema.parse(result.data ?? []);
}

type RequestClient = Pick<SupabaseClient, "auth" | "from" | "rpc">;

/** Chamado pelo QR: confirma usuário e senha da academia a cada abertura, sem usar a sessão salva no navegador. */
export async function openServiceRequestAsClient(client: RequestClient, input: {
  companyId: string; equipmentId: string; login: string; password: string; description: string; photos: unknown[];
}): Promise<ServiceRequest> {
  const signIn = await signInWithPin((credentials) => client.auth.signInWithPassword(credentials), loginEmail(input.login), input.password);
  if (signIn.error) throw signIn.error;
  try {
    const membership = await client.from("company_memberships").select("role")
      .eq("user_id", signIn.data.user?.id ?? "").eq("company_id", input.companyId).maybeSingle();
    if (membership.error) throw membership.error;
    if (membership.data?.role !== "client") throw new Error("Use o usuário e a senha da academia para abrir o chamado.");
    const result = await client.rpc("open_service_request", { p_company: input.companyId, p_equipment: input.equipmentId,
      p_description: input.description, ...(input.photos.length ? { p_photos: input.photos } : {}) });
    if (result.error) throw result.error;
    return serviceRequestSchema.parse(result.data);
  } finally {
    await client.auth.signOut({ scope: "local" });
  }
}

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

/** Identifica o rascunho do formulário: registro editado, chamado de origem ou "new". */
export function editorRecordKey(editor: { id?: string; serviceRequest?: { id: string } }) {
  return editor.id ?? (editor.serviceRequest ? `chamado-${editor.serviceRequest.id}` : "new");
}

/** OS em edição aberta a partir de um chamado: vai para o formulário de Nova OS já preenchida. */
export type ServiceRequestOrderDraft = { id: string; title: string; notes: string; photoCount: number; clientId: string; equipmentId: string };

/**
 * Dados iniciais da OS do chamado. A OS usa o id do chamado: se o vínculo no servidor falhar,
 * uma nova tentativa reaproveita a mesma OS em vez de duplicá-la.
 */
export function serviceRequestOrderDraft(data: Database, request: ServiceRequest): ServiceRequestOrderDraft {
  const client = data.clients.find((item) => item.id === request.clientId);
  if (!client) throw new Error("A academia deste chamado não está mais cadastrada.");
  const equipment = data.equipment.find((item) => item.id === request.equipmentId);
  const name = equipment?.name || request.equipmentName || "equipamento";
  const label = request.number ? `Chamado ${formatServiceRequestNumber(request)}` : "Chamado";
  return {
    id: request.id,
    title: `${label} · ${name}`.slice(0, 160),
    notes: [`${label} aberto por ${request.requesterName || "usuário da academia"} em ${displayDateTime(request.createdAt)}.`,
      `Equipamento: ${name}${equipment ? ` (${equipmentDisplayCode(equipment)})` : ""}`,
      request.description].join("\n\n").slice(0, 5000),
    photoCount: request.photoCount,
    clientId: client.id,
    equipmentId: equipment && equipment.clientId === client.id && !equipment.unlinked ? equipment.id : "",
  };
}
