import { useState } from "react";
import type { ReactNode } from "react";
import { Filter, MoreVertical, Plus, Printer, Search, Trash2, X } from "lucide-react";
import { Empty, Modal } from "./components";
import { DropdownMenu } from "./DropdownMenu";
import { currency, displayDate, makeId } from "./domain";
import type { Database } from "./domain";
import { entryBalance, reverseSettlement, settleFinanceEntry } from "./finance";
import { classifyFinanceEntry, financeManagement } from "./financeManagement";
import type { FinanceEntry } from "./financeSchema";
import { settlementCashAmount } from "./financeSchema";
import { chargeMailto, defaultSettlementDate, emptyAccountFilter, entryCategoryId, entryOrigin, filterAccounts, groupedBySupplierHtml,
  lateCharges, openPrintWindow, receiptsHtml, situationLabel, whatsappLink } from "./financeAccountsView";
import type { AccountFilter, AccountOption } from "./financeAccountsView";
import { formatPercent } from "./financePercent";
import { errorMessage } from "./useDatabase";
import "./FinanceAccounts.css";

type Commit = (update: Database | ((current: Database) => Database)) => void | Promise<void>;
type Dialog = { kind: "detail"; entryId: string } | { kind: "batch" } | { kind: "categories" } | null;
const paymentMethods = ["Pix", "Boleto", "Transferência", "Dinheiro", "Cartão", "Outro"];

export function FinanceAccountsList({ data, direction, today, commit, onSuccess, onCreate, onSettle, onClassify, onCancel, onOpenOrder,
  onNavigate, onExport, busy, fiscalStatus }: {
  data: Database; direction: FinanceEntry["kind"]; today: string; commit: Commit; onSuccess: (message: string) => void;
  onCreate: () => void; onSettle: (entry: FinanceEntry) => void; onClassify: (entry: FinanceEntry) => void;
  onCancel: (entry: FinanceEntry) => void; onOpenOrder: (id: string) => void; onNavigate: (tab: "Caixas e bancos" | "Recorrências" | "Cadastros gerenciais" | "Remessas") => void;
  onExport: (entries: FinanceEntry[]) => void; busy: boolean; fiscalStatus: (entry: FinanceEntry) => ReactNode;
}) {
  const [filter, setFilter] = useState<AccountFilter>(() => emptyAccountFilter(direction));
  const [draft, setDraft] = useState<AccountFilter>(filter);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [error, setError] = useState("");
  const receiving = direction === "Receber";
  const management = financeManagement(data);
  const entries = filterAccounts(data, filter, today);
  const chosen = entries.filter((entry) => selected.includes(entry.id));
  const options: AccountOption[] = ["Em aberto", "Atrasadas", "Emitidas", "Liquidadas", "Canceladas", "Todas"];
  const optionLabel = (option: AccountOption) => option === "Liquidadas" ? receiving ? "Recebidas" : "Pagas" : option;
  const categoryName = (entryId: string) => management.categories.find((item) => item.id === entryCategoryId(data, entryId))?.name;
  const accountName = (id: string) => data.finance.accounts.find((item) => item.id === id)?.name ?? "";

  async function run(update: (current: Database) => Database, message: string) {
    try { await commit(update); setError(""); onSuccess(message); return true; }
    catch (cause) { setError(errorMessage(cause)); return false; }
  }
  function print(kind: "recibo" | "duplicata", list: FinanceEntry[]) {
    try { if (!list.length) throw new Error("Selecione ao menos uma conta."); openPrintWindow(receiptsHtml(data, list, kind, today)); setError(""); }
    catch (cause) { setError(errorMessage(cause)); }
  }
  function rowActions(entry: FinanceEntry) {
    const open = !entry.canceled && entryBalance(entry) > 0;
    const client = entry.clientId ? data.clients.find((item) => item.id === entry.clientId) : undefined;
    return [
      ...(open ? [{ label: receiving ? "Baixa total do recebimento" : "Baixa total do pagamento", onSelect: () => onSettle(entry) },
        { label: "Baixa parcial", onSelect: () => onSettle(entry) }] : []),
      { label: "Imprimir recibo", onSelect: () => print("recibo", [entry]) },
      ...(receiving ? [{ label: "Imprimir duplicata", onSelect: () => print("duplicata", [entry]) },
        { label: "Enviar por e-mail", disabled: !client?.email, hint: client?.email ? undefined : "Cliente sem e-mail",
          onSelect: () => { location.href = chargeMailto(data, entry, today); } },
        { label: "Enviar por whatsapp", disabled: !client?.phone, hint: client?.phone ? undefined : "Cliente sem telefone",
          onSelect: () => { window.open(whatsappLink(data, entry, today), "_blank", "noopener"); } }] : []),
      { label: "Alterar categoria", onSelect: () => onClassify(entry) },
      ...(!entry.canceled ? [{ label: "Excluir", danger: true, disabled: busy, separatorBefore: true, onSelect: () => onCancel(entry) }] : []),
    ];
  }
  const detail = dialog?.kind === "detail" ? data.finance.entries.find((item) => item.id === dialog.entryId) : undefined;

  return <div className="finance-accounts">
    <div className="finance-accounts-main">
      <div className="finance-accounts-head">
        <h2>Contas a {receiving ? "receber" : "pagar"}</h2>
        <select aria-label="Conta financeira" value={filter.accountId} onChange={(event) => setFilter({ ...filter, accountId: event.target.value })}>
          <option value="">Todas as contas financeiras</option>
          {data.finance.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </select>
      </div>
      <div className="finance-accounts-toolbar">
        <label className="search-field"><Search size={16} /><input type="search" value={filter.query} maxLength={200}
          placeholder={`Pesquise por nome, e-mail, CPF/CNPJ, número ou histórico`}
          onChange={(event) => setFilter({ ...filter, query: event.target.value })} /></label>
        <button type="button" className={`button secondary${filtersOpen ? " active" : ""}`} onClick={() => { setDraft(filter); setFiltersOpen(!filtersOpen); }}>
          <Filter size={16} />Filtros</button>
        <label className="finance-accounts-period">Vencimento
          <input type="date" aria-label="Vencimento inicial" value={filter.from} onChange={(event) => setFilter({ ...filter, from: event.target.value })} />
          até<input type="date" aria-label="Vencimento final" value={filter.through} onChange={(event) => setFilter({ ...filter, through: event.target.value })} /></label>
        <button type="button" className="icon-button" title="Imprimir" aria-label="Imprimir" onClick={() => window.print()}><Printer size={18} /></button>
        <button type="button" className="icon-button" title="Excluir selecionadas" aria-label="Excluir selecionadas" disabled={chosen.length !== 1 || busy}
          onClick={() => chosen[0] && onCancel(chosen[0])}><Trash2 size={18} /></button>
      </div>
      <div className="finance-accounts-options" role="tablist" aria-label="Opção">
        {options.map((option) => <button type="button" role="tab" key={option} aria-selected={filter.option === option}
          className={filter.option === option ? "active" : ""} onClick={() => { setFilter({ ...filter, option }); setSelected([]); }}>
          {optionLabel(option)}</button>)}
      </div>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="finance-table finance-accounts-table"><table><thead><tr>
        <th><input type="checkbox" aria-label="Selecionar todas" checked={!!entries.length && chosen.length === entries.length}
          onChange={(event) => setSelected(event.target.checked ? entries.map((item) => item.id) : [])} /></th>
        <th>{receiving ? "Cliente" : "Fornecedor"}</th><th>Histórico</th><th>Forma de pagamento</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th />
      </tr></thead><tbody>{entries.map((entry) => {
        const situation = situationLabel(entry, today);
        return <tr key={entry.id} className="clickable" onClick={() => setDialog({ kind: "detail", entryId: entry.id })}>
          <td onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Selecionar ${entry.party}`} checked={selected.includes(entry.id)}
            onChange={(event) => setSelected(event.target.checked ? [...selected, entry.id] : selected.filter((id) => id !== entry.id))} /></td>
          <td><strong>{entry.party}</strong>{entry.details?.documentNumber && <small>Doc. {entry.details.documentNumber}</small>}</td>
          <td>{entry.description}<small>{entryOrigin(data, entry).label}{entry.installment && ` · Parcela ${entry.installment.number}/${entry.installment.count}`}
            {categoryName(entry.id) && ` · ${categoryName(entry.id)}`}</small></td>
          <td>{entry.paymentMethod}<small>{accountName(entry.accountId)}</small></td>
          <td>{displayDate(entry.dueOn)}</td>
          <td>{currency(entry.amount)}{!entry.canceled && entryBalance(entry) !== entry.amount && entryBalance(entry) > 0 &&
            <small>Saldo {currency(entryBalance(entry))}</small>}</td>
          <td><span className={`finance-badge ${situation.startsWith("Atrasada") ? "late" : situation === "Em aberto" || situation === "Parcial" ? "open" : situation === "Cancelada" ? "canceled" : "done"}`}>
            {situation}</span></td>
          <td onClick={(event) => event.stopPropagation()}><DropdownMenu compact triggerIcon={MoreVertical} label="" accessibleLabel={`Ações: ${entry.party}`}
            actions={rowActions(entry)} /></td>
        </tr>;
      })}</tbody></table></div>
      {!entries.length && <Empty title="Nenhuma conta encontrada" />}
    </div>

    <aside className="finance-accounts-side">
      <button type="button" className="button primary" onClick={onCreate}><Plus size={17} />Incluir conta</button>
      <div className="finance-accounts-side-actions">
        <button type="button" disabled={!chosen.some((item) => !item.canceled && entryBalance(item) > 0)} onClick={() => setDialog({ kind: "batch" })}>Baixar selecionados</button>
        <button type="button" disabled={!chosen.length} onClick={() => setDialog({ kind: "categories" })}>Alterar categorias</button>
        {receiving && <button type="button" onClick={() => onNavigate("Remessas")}>Gerar remessa</button>}
        {!receiving && <button type="button" disabled={!entries.length} onClick={() => {
          try { openPrintWindow(groupedBySupplierHtml(data, chosen.length ? chosen : entries, today)); } catch (cause) { setError(errorMessage(cause)); }
        }}>Imprimir agrupado por fornecedor</button>}
        <button type="button" disabled={!chosen.length} onClick={() => print("recibo", chosen)}>Gerar recibos</button>
        {receiving && <button type="button" disabled={!chosen.length} onClick={() => print("duplicata", chosen)}>Imprimir duplicatas</button>}
        <button type="button" disabled={!entries.length} onClick={() => onExport(entries)}>Exportar planilha</button>
      </div>
      <section><h3>Informações</h3>
        <p>Quantidade de contas a {receiving ? "receber" : "pagar"}<strong>{entries.length}</strong></p>
        <p>Valor total<strong>{currency(entries.reduce((sum, item) => sum + item.amount, 0))}</strong></p>
        <p>Saldo em aberto<strong>{currency(entries.reduce((sum, item) => sum + (item.canceled ? 0 : entryBalance(item)), 0))}</strong></p>
        {!!chosen.length && <p>Selecionadas<strong>{chosen.length} · {currency(chosen.reduce((sum, item) => sum + item.amount, 0))}</strong></p>}
      </section>
      <section><h3>Ferramentas de apoio</h3>
        <button type="button" className="text-button" onClick={() => onNavigate("Caixas e bancos")}>Gerenciar {receiving ? "recebimentos" : "pagamentos"}</button>
        <button type="button" className="text-button" onClick={() => onNavigate("Recorrências")}>Gerenciar contas recorrentes</button>
        <button type="button" className="text-button" onClick={() => onNavigate("Cadastros gerenciais")}>Gerenciar categorias</button>
        <a className="text-button" href="#preferences/financas">Configurações de contas a {receiving ? "receber" : "pagar"}</a>
      </section>
    </aside>

    {filtersOpen && <div className="finance-filter-drawer" role="dialog" aria-label="Filtrar">
      <div className="finance-filter-head"><h3>Filtrar</h3>
        <button type="button" className="icon-button" aria-label="Fechar filtros" onClick={() => setFiltersOpen(false)}><X size={18} /></button></div>
      <fieldset><legend>Opção</legend>{options.map((option) => <label key={option} className="checkbox-field">
        <input type="radio" name="finance-option" checked={draft.option === option} onChange={() => setDraft({ ...draft, option })} />{optionLabel(option)}</label>)}
        <small>"Em aberto" inclui as contas atrasadas.</small></fieldset>
      <label className="field">Categoria<select value={draft.categoryId} onChange={(event) => setDraft({ ...draft, categoryId: event.target.value })}>
        <option value="">Todas</option>{management.categories.filter((item) => item.kind === direction).map((item) =>
          <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="field">Forma de pagamento<select value={draft.paymentMethod} onChange={(event) => setDraft({ ...draft, paymentMethod: event.target.value })}>
        <option value="">Todas</option>{paymentMethods.map((item) => <option key={item}>{item}</option>)}</select></label>
      <div className="finance-filter-range"><label className="field">Valor de<input inputMode="decimal" value={draft.minValue}
        onChange={(event) => setDraft({ ...draft, minValue: event.target.value })} /></label>
        <label className="field">até<input inputMode="decimal" value={draft.maxValue} onChange={(event) => setDraft({ ...draft, maxValue: event.target.value })} /></label></div>
      <label className="field">Vendedor<input value={draft.seller} maxLength={200} onChange={(event) => setDraft({ ...draft, seller: event.target.value })} /></label>
      <div className="finance-filter-actions">
        <button type="button" className="button primary" onClick={() => { setFilter({ ...draft, query: filter.query }); setSelected([]); setFiltersOpen(false); }}>Filtrar</button>
        <button type="button" className="button secondary" onClick={() => { const empty = emptyAccountFilter(direction); setDraft(empty); setFilter(empty); setSelected([]); }}>Limpar filtros</button>
      </div>
    </div>}

    {detail && <EntryDetail data={data} entry={detail} today={today} receiving={receiving} fiscal={fiscalStatus(detail)}
      onClose={() => setDialog(null)} onOpenOrder={onOpenOrder}
      onSettle={() => { setDialog(null); onSettle(detail); }}
      onReverse={(settlementId) => { if (window.confirm("Estornar esta baixa e reabrir o saldo correspondente?"))
        void run((current) => reverseSettlement(current, detail.id, settlementId), "Baixa estornada."); }}
      actions={rowActions(detail)} />}
    {dialog?.kind === "batch" && <BatchSettlement data={data} entries={chosen.filter((item) => !item.canceled && entryBalance(item) > 0)}
      today={today} receiving={receiving} onClose={() => setDialog(null)}
      onSave={async (update, count) => { if (await run(update, `${count} conta(s) baixada(s).`)) { setDialog(null); setSelected([]); } }} />}
    {dialog?.kind === "categories" && <Modal title="Alterar categorias" onClose={() => setDialog(null)}>
      <form onSubmit={(event) => {
        event.preventDefault();
        const categoryId = String(new FormData(event.currentTarget).get("categoryId") ?? "");
        void run((current) => chosen.reduce((result, entry) => {
          const previous = financeManagement(result).classifications.find((item) => item.entryId === entry.id);
          return classifyFinanceEntry(result, { entryId: entry.id, ...(categoryId ? { categoryId } : {}),
            ...(previous?.costCenterId ? { costCenterId: previous.costCenterId } : {}) });
        }, current), `Categoria alterada em ${chosen.length} conta(s).`).then((ok) => { if (ok) setDialog(null); });
      }}>
        <div className="modal-body"><p>{chosen.length} conta(s) selecionada(s). O centro de custo de cada conta é mantido.</p>
          <label className="field">Nova categoria<select name="categoryId" defaultValue="">
            <option value="">Sem categoria</option>{management.categories.filter((item) => item.kind === direction && item.active).map((item) =>
              <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>
        <footer className="modal-actions"><button type="button" className="button secondary" onClick={() => setDialog(null)}>Cancelar</button>
          <button className="button primary">Alterar</button></footer>
      </form>
    </Modal>}
  </div>;
}

export function EntryDetail({ data, entry, today, receiving, fiscal, onClose, onOpenOrder, onSettle, onReverse, actions }: {
  data: Database; entry: FinanceEntry; today: string; receiving: boolean; fiscal: ReactNode; onClose: () => void;
  onOpenOrder: (id: string) => void; onSettle: () => void; onReverse: (settlementId: string) => void;
  actions: { label: string; onSelect: () => void; disabled?: boolean; danger?: boolean }[];
}) {
  const charges = lateCharges(entry, today);
  const origin = entryOrigin(data, entry);
  const management = financeManagement(data);
  const classification = management.classifications.find((item) => item.entryId === entry.id);
  const account = data.finance.accounts.find((item) => item.id === entry.accountId);
  const situation = situationLabel(entry, today);
  return <Modal wide title={`Conta a ${receiving ? "receber" : "pagar"}`} onClose={onClose}>
    <div className="modal-body finance-entry-detail">
      <div className="finance-entry-detail-status">
        <span className={`finance-badge ${situation.startsWith("Atrasada") ? "late" : situation === "Em aberto" || situation === "Parcial" ? "open" : "done"}`}
          title={charges.days ? `Atrasada por ${charges.days} dias` : undefined}>{situation}</span>
        {charges.days > 0 && <small>Atrasada por {charges.days} dias</small>}
        {fiscal}
      </div>
      <dl className="finance-entry-detail-grid">
        <div><dt>{receiving ? "Cliente" : "Fornecedor"}</dt><dd>{entry.party}</dd></div>
        <div><dt>Valor</dt><dd>{currency(entry.amount)}</dd></div>
        <div><dt>Emissão</dt><dd>{displayDate(entry.issuedOn)}</dd></div>
        <div><dt>Competência</dt><dd>{displayDate(entry.details?.competenceOn ?? entry.issuedOn)}</dd></div>
        <div><dt>Vencimento</dt><dd>{displayDate(entry.dueOn)}</dd></div>
        <div className="full"><dt>Histórico</dt><dd>{entry.description}</dd></div>
      </dl>
      <h3>Pagamento</h3>
      <dl className="finance-entry-detail-grid">
        <div><dt>Forma de pagamento</dt><dd>{entry.paymentMethod}</dd></div>
        <div><dt>Conta financeira</dt><dd>{account?.name ?? "—"}</dd></div>
        <div><dt>Categoria</dt><dd>{management.categories.find((item) => item.id === classification?.categoryId)?.name ?? "Sem categoria"}</dd></div>
        <div><dt>Centro de custo</dt><dd>{management.costCenters.find((item) => item.id === classification?.costCenterId)?.name ?? "—"}</dd></div>
        <div><dt>Vendedor</dt><dd>{entry.details?.seller || "—"}</dd></div>
        <div><dt>Nº documento</dt><dd>{entry.details?.documentNumber || "—"}</dd></div>
        <div><dt>Juros mensal (%)</dt><dd>{formatPercent(entry.details?.monthlyInterestBasisPoints ?? 0)}</dd></div>
        <div><dt>Multa (%)</dt><dd>{formatPercent(entry.details?.lateFineBasisPoints ?? 0)}</dd></div>
      </dl>
      {entry.installment && <p className="finance-statement-note">Parcela {entry.installment.number}/{entry.installment.count} · Total original: {currency(entry.installment.total)}.
        Cada parcela possui baixa e cancelamento independentes.</p>}
      {entry.retention && <p>Retenções: {currency(entry.retention.withheld)} · Líquido {currency(entry.retention.net)}</p>}
      <h3>Ocorrências</h3>
      {entry.settlements.length ? <div className="finance-table"><table><thead><tr><th>Data</th><th>Conta</th><th>Principal</th><th>Juros/multa/desconto</th><th>Valor movimentado</th><th /></tr></thead>
        <tbody>{entry.settlements.map((settlement) => <tr key={settlement.id}>
          <td>{displayDate(settlement.date)}</td><td>{data.finance.accounts.find((item) => item.id === settlement.accountId)?.name}</td>
          <td>{currency(settlement.amount)}</td>
          <td>{settlement.adjustment ? `${currency(settlement.adjustment.interest)} / ${currency(settlement.adjustment.fine)} / ${currency(settlement.adjustment.discount)}` : "—"}</td>
          <td>{currency(settlementCashAmount(settlement))}</td>
          <td>{settlement.reversed ? "Estornada" : <button type="button" className="text-button" onClick={() => onReverse(settlement.id)}>Estornar</button>}</td>
        </tr>)}</tbody></table></div> : <p>Nenhuma baixa registrada.</p>}
      {entry.settlements.filter((item) => item.adjustment).map((item) => <p key={item.id} className="finance-statement-note">
        Motivo do ajuste em {displayDate(item.date)}: {item.adjustment!.reason}</p>)}
      <div className="finance-entry-summary">
        <p>Vencimento original<strong>{displayDate(entry.dueOn)}</strong></p>
        <p>Valor original<strong>{currency(entry.amount)}</strong></p>
        <p>Principal liquidado<strong>{currency(entry.settlements.filter((item) => !item.reversed).reduce((sum, item) => sum + item.amount, 0))}</strong></p>
        <p>Saldo<strong>{currency(charges.balance)}</strong></p>
        <p>Juros<strong>{currency(charges.interest)}</strong></p>
        <p>Multa<strong>{currency(charges.fine)}</strong></p>
        <p>Valor total<strong>{currency(charges.total)}</strong></p>
      </div>
      {(entry.invoiceId || entry.retention) && charges.days > 0 && (charges.interest || charges.fine) > 0 &&
        <p className="finance-statement-note">Juros e multa são exibidos para cobrança. Em contas de OS/faturamento a baixa registra só o principal.</p>}
      {origin.kind !== "manual" && <p>Origem: {origin.kind === "os" && origin.id
        ? <button type="button" className="text-button" onClick={() => onOpenOrder(origin.id!)}>{origin.label}</button>
        : origin.kind === "venda" ? <a className="text-button" href="#sales/orders">{origin.label}</a> : origin.label}</p>}
    </div>
    <footer className="modal-actions">
      <DropdownMenu label="Mais ações" actions={actions.map((action) => ({ ...action, onSelect: () => { onClose(); action.onSelect(); } }))} />
      <button type="button" className="button secondary" onClick={onClose}>Fechar</button>
      {!entry.canceled && entryBalance(entry) > 0 && <button type="button" className="button primary" onClick={onSettle}>Dar baixa</button>}
    </footer>
  </Modal>;
}

function BatchSettlement({ data, entries, today, receiving, onClose, onSave }: {
  data: Database; entries: FinanceEntry[]; today: string; receiving: boolean; onClose: () => void;
  onSave: (update: (current: Database) => Database, count: number) => Promise<void>;
}) {
  const management = financeManagement(data);
  const accounts = data.finance.accounts.filter((item) => item.active);
  const [useDueDate, setUseDueDate] = useState(entries.some((entry) => defaultSettlementDate(data, entry, today) !== today));
  const [singleCategory, setSingleCategory] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState(accounts.some((item) => item.id === entries[0]?.accountId) ? entries[0].accountId : accounts[0]?.id ?? "");
  const [date, setDate] = useState(today);
  const [rows, setRows] = useState(() => Object.fromEntries(entries.map((entry) => {
    const charges = lateCharges(entry, today), manual = !entry.invoiceId && !entry.retention;
    return [entry.id, { interest: manual ? charges.interest : 0, fine: manual ? charges.fine : 0, discount: 0 }];
  })));
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const dateFor = (entry: FinanceEntry) => useDueDate && entry.dueOn <= today ? entry.dueOn : date;
  const cash = (entry: FinanceEntry) => entryBalance(entry) + rows[entry.id].interest + rows[entry.id].fine - rows[entry.id].discount;
  const total = entries.reduce((sum, entry) => sum + cash(entry), 0);
  const hasAdjustments = entries.some((entry) => rows[entry.id].interest || rows[entry.id].fine || rows[entry.id].discount);
  return <Modal wide title="Baixa de lançamentos" onClose={onClose}><form onSubmit={(event) => {
    event.preventDefault();
    try {
      if (!accountId) throw new Error("Selecione o destino (conta financeira).");
      if (hasAdjustments && !confirmed) throw new Error("Confirme os juros, multas e descontos.");
      const confirmedAt = new Date().toISOString();
      void onSave((current) => entries.reduce((result, entry) => {
        const row = rows[entry.id];
        const adjusted = row.interest || row.fine || row.discount;
        let next = settleFinanceEntry(result, entry.id, { id: makeId(), date: dateFor(entry), amount: entryBalance(entry), accountId,
          ...(adjusted ? { adjustment: { ...row, reason: "Baixa em lote com juros/multa por atraso calculados automaticamente.", confirmedAt } } : {}) }, Boolean(adjusted));
        if (singleCategory) {
          const previous = financeManagement(next).classifications.find((item) => item.entryId === entry.id);
          next = classifyFinanceEntry(next, { entryId: entry.id, ...(categoryId ? { categoryId } : {}),
            ...(previous?.costCenterId ? { costCenterId: previous.costCenterId } : {}) });
        }
        return next;
      }, current), entries.length);
    } catch (cause) { setError(errorMessage(cause)); }
  }}>
    <div className="modal-body">
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="finance-batch-switches">
        <label className="checkbox-field"><input type="checkbox" checked={singleCategory} onChange={(event) => setSingleCategory(event.target.checked)} />Categoria única para todos registros</label>
        <label className="checkbox-field"><input type="checkbox" checked={useDueDate} onChange={(event) => setUseDueDate(event.target.checked)} />Utilizar data de vencimento</label>
      </div>
      <div className="form-grid">
        <label className="field">Destino<select required value={accountId} onChange={(event) => setAccountId(event.target.value)}>
          <option value="">Selecione</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {singleCategory && <label className="field">Categoria<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
          <option value="">Sem categoria</option>{management.categories.filter((item) => item.kind === (receiving ? "Receber" : "Pagar") && item.active)
            .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
        <label className="field">Data do {receiving ? "recebimento" : "pagamento"}<input type="date" required max={today} value={date}
          onChange={(event) => setDate(event.target.value)} /></label>
        <label className="field">Valor total<input readOnly value={currency(total)} /></label>
      </div>
      <h3>Lançamentos selecionados</h3>
      <div className="finance-table"><table><thead><tr><th>{receiving ? "Cliente" : "Fornecedor"}</th><th>Vencimento</th><th>Data</th><th>Saldo</th>
        <th>Juros</th><th>Multa</th><th>Desconto</th><th>Valor {receiving ? "recebido" : "pago"}</th></tr></thead>
        <tbody>{entries.map((entry) => {
          const manual = !entry.invoiceId && !entry.retention;
          return <tr key={entry.id}><td>{entry.party}<small>{entry.description}</small></td><td>{displayDate(entry.dueOn)}</td><td>{displayDate(dateFor(entry))}</td>
            <td>{currency(entryBalance(entry))}</td>
            {(["interest", "fine", "discount"] as const).map((key) => <td key={key}>{manual
              ? <input type="number" min="0" step="0.01" aria-label={`${key} ${entry.party}`} value={rows[entry.id][key] / 100}
                onChange={(event) => { setConfirmed(false); setRows({ ...rows, [entry.id]: { ...rows[entry.id], [key]: Math.max(0, Math.round(Number(event.target.value) * 100) || 0) } }); }} />
              : <span title="Contas de OS/faturamento recebem baixa só do principal">—</span>}</td>)}
            <td><strong>{currency(cash(entry))}</strong></td></tr>;
        })}</tbody></table></div>
      {hasAdjustments && <label className="checkbox-field"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        Conferi os juros, multas, descontos e o valor efetivamente {receiving ? "recebido" : "pago"}.</label>}
      <p className="finance-statement-note">Juros e multa vêm calculados pela taxa da conta (juros mensal pro rata por dia + multa única). Contas geradas por OS/faturamento recebem baixa só do principal.</p>
    </div>
    <footer className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
      <button className="button primary" disabled={!entries.length}>Baixar {receiving ? "recebimento" : "pagamento"}</button></footer>
  </form></Modal>;
}
