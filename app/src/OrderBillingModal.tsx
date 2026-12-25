import { useState } from "react";
import { currency, localDay } from "./domain";
import type { Database, Order } from "./domain";
import { billOrders, previewBilling } from "./finance";
import type { BillingKind, BillingTerms } from "./financeSchema";
import { Modal } from "./components";
import { errorMessage } from "./useDatabase";

type Commit = (update: (current: Database) => Database) => unknown;

/** Lançar contas direto na OS, como no Bling: uma conta a receber por grupo (Produtos → NF-e; Serviços → NFS-e). */
export function OrderBillingModal({ data, order, commit, onClose, onBilled }: {
  data: Database; order: Order; commit: Commit; onClose: () => void; onBilled: (message: string) => void;
}) {
  const [preview] = useState(() => {
    try { return { groups: previewBilling(data, [order.id]), error: "" }; }
    catch (cause) { return { groups: [] as ReturnType<typeof previewBilling>, error: errorMessage(cause) }; }
  });
  const accounts = data.finance.accounts.filter((account) => account.active);
  const [terms, setTerms] = useState<Partial<Record<BillingKind, BillingTerms>>>(() => Object.fromEntries(preview.groups.map((group) =>
    [group.kind, { accountId: accounts[0]?.id ?? "", dueOn: localDay(), paymentMethod: "Pix" }])));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function confirm() {
    setError("");
    setSaving(true);
    try {
      await commit((current) => billOrders(current, [order.id], terms, preview.groups));
      onBilled(`Contas lançadas para ${order.code}. Confira em Financeiro › Contas a receber.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  return <Modal title={`Lançar contas · ${order.code}`} onClose={onClose}>
    {(preview.error || error) && <div className="error-message" role="alert">{preview.error || error}</div>}
    <div className="sales-order-billing">
      <p>Cria o faturamento interno e uma conta a receber para cada grupo. Produtos seguem para NF-e e serviços (inclui deslocamento e custos) para NFS-e.</p>
      {!accounts.length && <p role="alert">Cadastre uma conta bancária ativa em Financeiro antes de lançar contas.</p>}
      {preview.groups.map((group) => {
        const current = terms[group.kind]!;
        const update = (change: Partial<BillingTerms>) => setTerms((value) => ({ ...value, [group.kind]: { ...current, ...change } }));
        return <fieldset key={group.kind} className="sales-order-billing-group">
          <legend>{group.kind} · {currency(group.amount)} <small>{group.kind === "Produtos" ? "NF-e" : "NFS-e"}</small></legend>
          <div className="form-grid">
            <label className="field"><span>Conta bancária</span><select required value={current.accountId} aria-label={`Conta bancária de ${group.kind}`}
              onChange={(event) => update({ accountId: event.target.value })}>
              <option value="">Selecione</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select></label>
            <label className="field"><span>Vencimento</span><input type="date" required value={current.dueOn} aria-label={`Vencimento de ${group.kind}`}
              onChange={(event) => update({ dueOn: event.target.value })} /></label>
            <label className="field"><span>Forma de pagamento</span><select value={current.paymentMethod} aria-label={`Forma de pagamento de ${group.kind}`}
              onChange={(event) => update({ paymentMethod: event.target.value as BillingTerms["paymentMethod"] })}>
              <option>Pix</option><option>Boleto</option>
            </select></label>
          </div>
        </fieldset>;
      })}
      {preview.groups.length > 0 && <p className="sales-order-grand-total">Total: <strong>{currency(preview.groups.reduce((sum, group) => sum + group.amount, 0))}</strong></p>}
    </div>
    <div className="modal-footer">
      <button type="button" className="button secondary" onClick={onClose}>Voltar</button>
      <button type="button" className="button primary" onClick={() => void confirm()}
        disabled={saving || !preview.groups.length || preview.groups.some((group) => !terms[group.kind]?.accountId || !terms[group.kind]?.dueOn)}>
        {saving ? "Lançando..." : "Lançar contas"}
      </button>
    </div>
  </Modal>;
}
