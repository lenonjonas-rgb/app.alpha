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

export function moduleLabels(modules: readonly string[]): string {
  const labels = systemModules.filter((module) => modules.includes(module.id)).map((module) => module.label);
  return labels.length ? labels.join(", ") : "Nenhum módulo";
}
