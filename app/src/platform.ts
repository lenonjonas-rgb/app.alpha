import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { companyRoles } from "./userAccess";
import { allModuleIds, systemModules } from "./modules";

export const contractStatuses = ["active", "suspended", "cancelled"] as const;
export type ContractStatus = (typeof contractStatuses)[number];
export const contractStatusLabels: Record<ContractStatus, string> = {
  active: "Ativo", suspended: "Suspenso", cancelled: "Cancelado",
};

export const contractSchema = z.object({
  document: z.string(), contactName: z.string(), contactEmail: z.string(), contactPhone: z.string(),
  plan: z.string(), monthlyCents: z.coerce.number(), dueDay: z.coerce.number(),
  startDate: z.string(), endDate: z.string().nullable(), userLimit: z.coerce.number(),
  status: z.enum(contractStatuses), notes: z.string(), attachmentName: z.string().nullable(),
  updatedAt: z.string(), modules: z.array(z.string()).default(allModuleIds),
});
export type CompanyContract = z.infer<typeof contractSchema>;

export const platformCompaniesSchema = z.array(z.object({
  id: z.uuid(), name: z.string(), createdAt: z.string(),
  contract: contractSchema.nullable(), users: z.coerce.number(), clientUsers: z.coerce.number(),
}));
export type PlatformCompany = z.infer<typeof platformCompaniesSchema>[number];

export const companyUsersSchema = z.array(z.object({
  userId: z.uuid(), name: z.string(), login: z.string(), role: z.enum(companyRoles),
  clientId: z.string().nullish(), clientName: z.string().nullish(), platformAdmin: z.boolean().optional(),
}));
export type CompanyUser = z.infer<typeof companyUsersSchema>[number];

/** Valores enviados a platform_save_contract; `attachment` só vai quando o PDF muda (null remove). */
export type ContractInput = Omit<CompanyContract, "status" | "attachmentName" | "updatedAt" | "endDate"> & {
  endDate: string;
  attachment?: { name: string; data: string } | null;
};

export const maxContractPdfBytes = 2 * 1024 * 1024;

export function contractInput(fields: FormData): ContractInput {
  const text = (name: string) => String(fields.get(name) ?? "").trim();
  const monthly = Number(text("monthly").replace(",", "."));
  const dueDay = Number(text("dueDay"));
  const userLimit = Number(text("userLimit"));
  const startDate = text("startDate");
  const endDate = text("endDate");
  if (!text("plan")) throw new Error("Informe o plano contratado.");
  if (!Number.isFinite(monthly) || monthly < 0) throw new Error("Informe um valor mensal válido.");
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) throw new Error("O dia de vencimento deve ser de 1 a 31.");
  if (!Number.isInteger(userLimit) || userLimit < 1 || userLimit > 1000) throw new Error("O limite de usuários deve ser de 1 a 1000.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new Error("Informe a data de início do contrato.");
  if (endDate && endDate < startDate) throw new Error("A data de término não pode ser anterior ao início.");
  const known = new Set<string>(systemModules.map((module) => module.id));
  const modules = fields.getAll("modules").map(String).filter((module) => known.has(module));
  if (!modules.length) throw new Error("Libere pelo menos um módulo do sistema.");
  return {
    document: text("document").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20), contactName: text("contactName"),
    contactEmail: text("contactEmail"), contactPhone: text("contactPhone"), plan: text("plan"),
    monthlyCents: Math.round(monthly * 100), dueDay, startDate, endDate, userLimit, notes: text("notes"), modules,
  };
}

/** Usuários da equipe (não academias) contam no limite do contrato. */
export function usersOverLimit(company: Pick<PlatformCompany, "users" | "contract">): boolean {
  return Boolean(company.contract && company.users >= company.contract.userLimit);
}

export function readPdf(file: File): Promise<{ name: string; data: string }> {
  if (file.type !== "application/pdf") return Promise.reject(new Error("Anexe o contrato em PDF."));
  if (file.size > maxContractPdfBytes) return Promise.reject(new Error("O PDF deve ter até 2 MB."));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name.slice(0, 200), data: String(reader.result) });
    reader.onerror = () => reject(new Error("Não foi possível ler o PDF."));
    reader.readAsDataURL(file);
  });
}

/** Bloqueia o uso quando o contrato da empresa do usuário está suspenso ou cancelado. */
export async function assertCompanyAccess(client: SupabaseClient): Promise<void> {
  const result = await client.rpc("company_access_status");
  if (result.error) throw result.error;
  if (result.data === "suspended") throw new Error("Acesso da empresa suspenso. Fale com o administrador da plataforma.");
  if (result.data === "cancelled") throw new Error("Contrato da empresa cancelado. Fale com o administrador da plataforma.");
}

/** Módulos liberados no contrato da empresa do usuário logado. */
export async function loadCompanyModules(client: SupabaseClient): Promise<string[]> {
  const result = await client.rpc("company_modules");
  if (result.error) throw result.error;
  return z.array(z.string()).parse(result.data);
}

/** Chama a função manage-users e devolve a mensagem de erro do servidor quando houver. */
export async function invokeManageUsers<T = unknown>(body: Record<string, unknown>, fallback: string): Promise<T> {
  if (!supabase) throw new Error("Supabase não configurado.");
  const result = await supabase.functions.invoke("manage-users", { body });
  if (result.error) {
    let detail = "";
    if ("context" in result.error && result.error.context instanceof Response) {
      const payload: unknown = await result.error.context.json().catch(() => null);
      if (payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string") detail = payload.error;
    }
    throw new Error(detail || fallback);
  }
  return result.data as T;
}
