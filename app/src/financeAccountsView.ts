import type { Database } from "./domain";
import { currency, displayDate } from "./domain";
import { entryBalance, entryStatus } from "./finance";
import { financeManagement } from "./financeManagement";
import type { FinanceEntry } from "./financeSchema";
import { fillTemplate, preferenceText, preferenceToggle } from "./preferences";

export type AccountOption = "Todas" | "Em aberto" | "Atrasadas" | "Emitidas" | "Liquidadas" | "Canceladas";
export type AccountFilter = {
  kind: FinanceEntry["kind"]; query: string; option: AccountOption; from: string; through: string;
  accountId: string; categoryId: string; paymentMethod: string; seller: string; minValue: string; maxValue: string;
};
export const emptyAccountFilter = (kind: FinanceEntry["kind"]): AccountFilter => ({
  kind, query: "", option: "Em aberto", from: "", through: "", accountId: "", categoryId: "", paymentMethod: "", seller: "", minValue: "", maxValue: "",
});

const dayMs = 86_400_000;
export function daysLate(entry: FinanceEntry, today: string) {
  if (entry.canceled || entryBalance(entry) <= 0 || entry.dueOn >= today) return 0;
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${entry.dueOn}T12:00:00Z`)) / dayMs);
}

// Mesma regra do Bling: juros simples pro rata (taxa mensal / 30 por dia de atraso) e multa única sobre o saldo.
export function lateCharges(entry: FinanceEntry, today: string) {
  const days = daysLate(entry, today);
  const balance = entry.canceled ? 0 : entryBalance(entry);
  const interest = days ? Math.round(balance * (entry.details?.monthlyInterestBasisPoints ?? 0) / 10000 * days / 30) : 0;
  const fine = days ? Math.round(balance * (entry.details?.lateFineBasisPoints ?? 0) / 10000) : 0;
  return { days, balance, interest, fine, total: balance + interest + fine };
}

export type EntryOrigin = { label: string; kind: "os" | "venda" | "compra" | "recorrencia" | "faturamento" | "manual"; id?: string };
export function entryOrigin(data: Database, entry: FinanceEntry): EntryOrigin {
  const invoice = entry.invoiceId ? data.finance.invoices.find((item) => item.id === entry.invoiceId) : undefined;
  const first = invoice?.orders[0];
  if (first) {
    const os = data.orders.find((item) => item.id === first.orderId);
    if (os) return { label: `Ref. a ordem de serviço nº ${os.code}`, kind: "os", id: os.id };
    const sale = data.salesOrders.find((item) => item.id === first.orderId);
    if (sale) return { label: `Ref. ao pedido de venda nº ${sale.code}`, kind: "venda", id: sale.id };
    return { label: `Ref. ao faturamento ${invoice.orders.map((item) => item.code).join(", ")}`, kind: "faturamento" };
  }
  if (entry.purchaseId) return { label: `Ref. ao pedido de compra ${entry.purchaseId}`, kind: "compra", id: entry.purchaseId };
  if (entry.recurrence) return { label: `Conta recorrente · mês ${entry.recurrence.period}`, kind: "recorrencia" };
  return { label: "Lançamento manual", kind: "manual" };
}

export function entryCategoryId(data: Database, entryId: string) {
  return financeManagement(data).classifications.find((item) => item.entryId === entryId)?.categoryId ?? "";
}

export function situationLabel(entry: FinanceEntry, today: string) {
  const status = entryStatus(entry, today);
  if (status === "Atrasada") return daysLate(entry, today) > 30 ? "Atrasada demais" : "Atrasada";
  return status;
}

export function filterAccounts(data: Database, filter: AccountFilter, today: string) {
  const query = filter.query.trim().toLocaleLowerCase("pt-BR");
  const toCents = (value: string) => value.trim() === "" ? null : Math.round(Number(value.replace(",", ".")) * 100);
  const min = toCents(filter.minValue), max = toCents(filter.maxValue);
  const categories = new Map(financeManagement(data).classifications.map((item) => [item.entryId, item.categoryId]));
  return data.finance.entries.filter((entry) => {
    if (entry.kind !== filter.kind) return false;
    const status = entryStatus(entry, today), open = !entry.canceled && entryBalance(entry) > 0;
    const matchesOption = filter.option === "Todas" ? true
      : filter.option === "Em aberto" ? open
        : filter.option === "Atrasadas" ? status === "Atrasada"
          : filter.option === "Emitidas" ? !entry.canceled
            : filter.option === "Liquidadas" ? !entry.canceled && !open : entry.canceled;
    if (!matchesOption) return false;
    if (filter.from && entry.dueOn < filter.from) return false;
    if (filter.through && entry.dueOn > filter.through) return false;
    if (filter.accountId && entry.accountId !== filter.accountId) return false;
    if (filter.categoryId && categories.get(entry.id) !== filter.categoryId) return false;
    if (filter.paymentMethod && entry.paymentMethod !== filter.paymentMethod) return false;
    if (filter.seller && !(entry.details?.seller ?? "").toLocaleLowerCase("pt-BR").includes(filter.seller.toLocaleLowerCase("pt-BR"))) return false;
    if (min !== null && Number.isFinite(min) && entry.amount < min) return false;
    if (max !== null && Number.isFinite(max) && entry.amount > max) return false;
    if (!query) return true;
    const client = entry.clientId ? data.clients.find((item) => item.id === entry.clientId) : undefined;
    return [entry.party, entry.description, entry.details?.documentNumber, client?.email, client?.document, entryOrigin(data, entry).label]
      .join(" ").toLocaleLowerCase("pt-BR").includes(query);
  }).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.id.localeCompare(b.id));
}

export function chargeMessage(data: Database, entry: FinanceEntry, today: string) {
  const charges = lateCharges(entry, today);
  const template = preferenceText(data.settings.preferences, "receber.cobranca.mensagem") ||
    "Olá {cliente}, tudo bem? Segue a cobrança referente a {historico}, no valor de {valor}, com vencimento em {vencimento}. Qualquer dúvida estamos à disposição. {empresa}";
  return fillTemplate(template, {
    cliente: entry.party, valor: currency(charges.total || entryBalance(entry)), vencimento: displayDate(entry.dueOn),
    historico: entry.description, documento: entry.details?.documentNumber ?? "", empresa: data.settings.company,
  });
}

export function whatsappLink(data: Database, entry: FinanceEntry, today: string) {
  const client = entry.clientId ? data.clients.find((item) => item.id === entry.clientId) : undefined;
  let phone = (client?.phone ?? "").replace(/\D/g, "");
  if (phone && phone.length <= 11) phone = `55${phone}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(chargeMessage(data, entry, today))}`;
}

export function chargeMailto(data: Database, entry: FinanceEntry, today: string) {
  const client = entry.clientId ? data.clients.find((item) => item.id === entry.clientId) : undefined;
  const subject = preferenceText(data.settings.preferences, "receber.cobranca.assunto") || `Cobrança - ${data.settings.company}`;
  const cc = preferenceText(data.settings.preferences, "receber.cobranca.copia");
  const params = new URLSearchParams({ subject, body: chargeMessage(data, entry, today), ...(cc ? { cc } : {}) });
  return `mailto:${encodeURIComponent(client?.email ?? "")}?${params.toString().replace(/\+/g, "%20")}`;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function receiptsHtml(data: Database, entries: FinanceEntry[], kind: "recibo" | "duplicata", today: string) {
  const settings = data.settings;
  const prefKey = entries[0]?.kind === "Pagar" ? "pagar.reciboCabecalho" : "receber.reciboCabecalho";
  const header = preferenceToggle(settings.preferences, prefKey) ? `<header>${settings.logo ? `<img src="${settings.logo}" alt="">` : ""}
    <div><strong>${escapeHtml(settings.legalName || settings.company)}</strong><br>${settings.cnpj ? `CNPJ ${escapeHtml(settings.cnpj)}<br>` : ""}
    ${escapeHtml(settings.address)}${settings.phone ? ` · ${escapeHtml(settings.phone)}` : ""}</div></header>` : "";
  const title = kind === "duplicata"
    ? preferenceText(settings.preferences, "receber.tituloCredito") === "Nota Promissória" ? "NOTA PROMISSÓRIA" : "DUPLICATA"
    : "RECIBO";
  const body = entries.map((entry) => {
    const paid = entry.settlements.filter((item) => !item.reversed).reduce((sum, item) => sum + item.amount, 0);
    const value = kind === "recibo" ? paid || entry.amount : entryBalance(entry) || entry.amount;
    const text = kind === "duplicata"
      ? `Pagarei(emos) por esta ${title === "DUPLICATA" ? "duplicata" : "nota promissória"} a <b>${escapeHtml(settings.legalName || settings.company)}</b>
         a quantia de <b>${currency(value)}</b>, com vencimento em <b>${displayDate(entry.dueOn)}</b>, referente a ${escapeHtml(entry.description)}.`
      : entry.kind === "Receber"
        ? `Recebemos de <b>${escapeHtml(entry.party)}</b> a importância de <b>${currency(value)}</b>, referente a ${escapeHtml(entry.description)}.`
        : `Recebi(emos) de <b>${escapeHtml(settings.legalName || settings.company)}</b> a importância de <b>${currency(value)}</b>, referente a ${escapeHtml(entry.description)}, pago a ${escapeHtml(entry.party)}.`;
    return `<section>${header}<h1>${title} <span>${currency(value)}</span></h1>
      ${entry.details?.documentNumber ? `<p>Documento nº ${escapeHtml(entry.details.documentNumber)}</p>` : ""}
      <p>${text}</p><p class="date">${displayDate(today)}</p>
      <p class="sign">______________________________________<br>${escapeHtml(kind === "duplicata" || entry.kind === "Pagar" ? entry.party : settings.legalName || settings.company)}</p></section>`;
  }).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title><style>
    body{font:14px Arial,sans-serif;color:#222;margin:24px} section{border:1px solid #999;padding:20px;margin-bottom:24px;page-break-inside:avoid}
    header{display:flex;gap:16px;align-items:center;border-bottom:1px solid #ccc;padding-bottom:10px;margin-bottom:12px} header img{max-height:60px;max-width:160px}
    h1{display:flex;justify-content:space-between;font-size:20px} .date{text-align:right} .sign{text-align:center;margin-top:40px}
  </style></head><body>${body}<script>print()</script></body></html>`;
}

export function groupedBySupplierHtml(data: Database, entries: FinanceEntry[], today: string) {
  const groups = new Map<string, FinanceEntry[]>();
  for (const entry of entries) groups.set(entry.party, [...(groups.get(entry.party) ?? []), entry]);
  const rows = [...groups].sort(([a], [b]) => a.localeCompare(b, "pt-BR")).map(([party, items]) => `<h2>${escapeHtml(party)}</h2><table>
    <tr><th>Vencimento</th><th>Histórico</th><th>Situação</th><th>Valor</th></tr>${items.map((entry) => `<tr><td>${displayDate(entry.dueOn)}</td>
    <td>${escapeHtml(entry.description)}</td><td>${entryStatus(entry, today)}</td><td>${currency(entry.amount)}</td></tr>`).join("")}
    <tr><th colspan="3">Total</th><th>${currency(items.reduce((sum, item) => sum + item.amount, 0))}</th></tr></table>`).join("");
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Contas a pagar por fornecedor</title><style>
    body{font:13px Arial,sans-serif;margin:24px} table{width:100%;border-collapse:collapse;margin-bottom:16px} th,td{border-bottom:1px solid #ccc;padding:5px;text-align:left}
  </style></head><body><h1>Contas a pagar agrupadas por fornecedor · ${escapeHtml(data.settings.company)}</h1>${rows}<script>print()</script></body></html>`;
}

export function openPrintWindow(html: string) {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, "_blank");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (!opened) throw new Error("O navegador bloqueou a janela de impressão. Permita pop-ups para este site.");
}

export function defaultSettlementDate(data: Database, entry: FinanceEntry, today: string) {
  return preferenceToggle(data.settings.preferences, "receber.vencimentoComoBaixa") && entry.dueOn <= today ? entry.dueOn : today;
}
