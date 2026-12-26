import type { ManagementTab } from "./FinanceManagementPanel";

export type FinanceTab = ManagementTab | "Compras e fornecedores" | "Recorrências" | "Transferências" | "Conciliação bancária" |
  "Contas a receber" | "Contas a pagar" | "Bancos" | "Caixas e bancos" | "Controle de caixa" | "Ficha financeira" | "Comissões" |
  "Faturamentos" | "Fiscal" | "Remessas" | "Serviços externos";

export const financeTabSlugs: Record<string, FinanceTab> = {
  receber: "Contas a receber", pagar: "Contas a pagar", "caixas-bancos": "Caixas e bancos", "controle-caixa": "Controle de caixa",
  ficha: "Ficha financeira", comissoes: "Comissões", faturamentos: "Faturamentos", bancos: "Bancos", transferencias: "Transferências",
  conciliacao: "Conciliação bancária", compras: "Compras e fornecedores", recorrencias: "Recorrências", gerencial: "Painel gerencial",
  "fluxo-caixa": "Fluxo de caixa", relatorios: "Relatórios", cadastros: "Cadastros gerenciais", fiscal: "Fiscal", remessas: "Remessas",
  "servicos-externos": "Serviços externos",
};

export function financeTabFromHash(hash: string) {
  const [section, slug] = hash.replace(/^#/, "").split("/");
  return section === "finance" && slug ? financeTabSlugs[slug] : undefined;
}
