import { localDay } from "./domain";
import type { FinanceEntry } from "./financeSchema";

export function FinanceEntryDetailsFields({ kind, recurring = false }: { kind: FinanceEntry["kind"]; recurring?: boolean }) {
  return <>
    <label className="field">{recurring ? "Competência da primeira ocorrência" : "Competência"}
      <input type="date" name="competenceOn" required defaultValue={localDay()} /></label>
    <label className="field">Número do documento<input name="documentNumber" maxLength={200} /></label>
    {kind === "Receber" && <label className="field">Vendedor<input name="seller" maxLength={160} /></label>}
    <label className="field">Juros mensal (%)<input type="number" name="monthlyInterestRate" min="0" max="100" step="0.01" required defaultValue="0" /></label>
    <label className="field">Multa (%)<input type="number" name="lateFineRate" min="0" max="100" step="0.01" required defaultValue="0" /></label>
    <p className="full">Em contas manuais, juros e multa são calculados na baixa conforme os dias de atraso (como no Bling) e podem ser revisados. Em contas de OS/faturamento ficam só como referência de cobrança.
      {recurring && " A competência avança mensalmente a partir da primeira ocorrência."}</p>
  </>;
}
