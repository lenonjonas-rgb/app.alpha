/** Módulos vendidos por contrato. Novos módulos entram aqui e passam a aparecer no contrato das empresas. */
export const systemModules = [
  { id: "operation", label: "Operação", description: "Agenda, ordens de serviço, orçamentos, chamados e vendas" },
  { id: "registry", label: "Cadastros", description: "Clientes, equipamentos, questionários, estoque e serviços" },
  { id: "finance", label: "Financeiro", description: "Contas a pagar e receber, caixa, cobranças e fiscal" },
  { id: "admin", label: "Administração", description: "Relatórios gerenciais" },
] as const;
export type ModuleId = (typeof systemModules)[number]["id"];
export const allModuleIds: string[] = systemModules.map((module) => module.id);

const moduleByGroup: Record<string, ModuleId> = {
  Operação: "operation", Cadastros: "registry", Financeiro: "finance", Administração: "admin",
};
/** Configurações e Preferências ficam sempre disponíveis para a empresa administrar a própria conta. */
const alwaysAvailable = new Set(["settings", "preferences"]);

export function navigationAllowed(item: { id: string; group: string }, modules: readonly string[]): boolean {
  if (alwaysAvailable.has(item.id)) return true;
  const module = moduleByGroup[item.group];
  return !module || modules.includes(module);
}

const registryWriters: ModuleId[] = ["registry", "operation", "finance"];
/**
 * Módulos que podem gravar cada parte dos dados da empresa. Mantenha igual a
 * public.company_module_data_keys (migration 20270105010000_company_module_enforcement.sql):
 * o servidor desfaz a gravação das partes cujos módulos não estão liberados.
 */
export const moduleDataWriters: Record<string, readonly ModuleId[]> = {
  orders: ["operation"], quotes: ["operation"], salesOrders: ["operation"], maintenanceContracts: ["operation"],
  expenses: ["operation", "finance"], outgoingInvoices: ["operation", "finance"],
  serviceInvoices: ["operation", "finance"], contractCharges: ["operation", "finance"],
  finance: ["finance"],
  clients: registryWriters, equipment: registryWriters, equipmentBrands: registryWriters,
  equipmentModels: registryWriters, supplierEquipment: registryWriters, products: registryWriters,
  services: registryWriters, movements: registryWriters, inventory: registryWriters,
  questionnaires: registryWriters, orderTypeQuestionnaires: registryWriters, maintenanceEquipmentTypes: registryWriters,
};

/** Primeira parte dos dados alterada sem módulo liberado, com o nome do módulo que falta. */
export function blockedModuleChange(previous: Record<string, unknown>, next: Record<string, unknown>, modules: readonly string[]): string | null {
  for (const [key, writers] of Object.entries(moduleDataWriters)) {
    if (writers.some((module) => modules.includes(module))) continue;
    if (JSON.stringify(previous[key]) !== JSON.stringify(next[key]))
      return systemModules.find((module) => module.id === writers[0])?.label ?? writers[0];
  }
  return null;
}

export function moduleLabels(modules: readonly string[]): string {
  const labels = systemModules.filter((module) => modules.includes(module.id)).map((module) => module.label);
  return labels.length ? labels.join(", ") : "Nenhum módulo";
}
