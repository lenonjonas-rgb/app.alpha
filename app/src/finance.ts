import { getOrderDetails, localDay, makeId, orderBillingDetails, orderValues, salesOrderLineTotal, validateDatabase } from "./domain";
import type { Database, OrderDetails } from "./domain";
import { bankAccountSchema, billingKinds, financeEntrySchema, financeSettlementSchema } from "./financeSchema";
import type { BankAccount, BillingKind, BillingTerms, FinanceEntry, Invoice } from "./financeSchema";
import type { BillingItem } from "./financeSchema";
import { travelValues } from "./travel";
import { fiscalRetentionSchema } from "./fiscalRetentions";
import type { z } from "zod";

export function splitBillingValues(details: OrderDetails) {
  const products = details.items.filter((item) => item.kind === "produto")
    .reduce((sum, item) => sum + Math.round(item.quantity * item.price) - item.discount, 0);
  const values = orderValues(details);
  const services = values.items - products + values.costs + values.travel;
  const base = products + services;
  if (![products, services, base, values.discount].every((value) => Number.isSafeInteger(value) && value >= 0) || values.discount > base)
    throw new Error("Confira os valores e descontos da OS antes de faturar.");
  // Rateio proporcional arredondado, atribuindo o restante aos serviços sem perder centavos.
  const productDiscount = base ? Number((BigInt(values.discount) * BigInt(products) * 2n + BigInt(base)) / (BigInt(base) * 2n)) : 0;
  return { products: products - productDiscount, services: services - (values.discount - productDiscount) };
}

export function billingItemSnapshots(details: OrderDetails, kind: BillingKind, amount: number): BillingItem[] {
  const items: BillingItem[] = details.items.filter((item) => item.kind === (kind === "Produtos" ? "produto" : "servico")).map((item) => ({
    id: `item:${item.id}`, source: "item", kind: item.kind, referenceId: item.referenceId, name: item.name,
    quantity: item.quantity, price: item.price, gross: Math.round(item.quantity * item.price), itemDiscount: item.discount, orderDiscount: 0,
  }));
  if (kind === "Serviços") {
    const extra = (id: string, source: BillingItem["source"], name: string, value: number) => {
      if (value > 0) items.push({ id, source, kind: "servico", name, quantity: 1, price: value, gross: value, itemDiscount: 0, orderDiscount: 0 });
    };
    for (const cost of details.costs) extra(`cost:${cost.id}`, "cost", cost.name, cost.value);
    if (details.travel?.chargeTravel) {
      extra("travel", "travel", "Deslocamento", travelValues(details.travel).mileageCharge);
      extra("toll", "toll", "Pedágio ida e volta", details.travel.tolls);
    }
  }
  if (new Set(items.map((item) => item.id)).size !== items.length) throw new Error("Itens duplicados na OS.");
  return distributeOrderDiscount(items, amount);
}

function distributeOrderDiscount(items: BillingItem[], amount: number) {
  const base = items.reduce((sum, item) => sum + item.gross - item.itemDiscount, 0);
  const discount = base - amount;
  if (!Number.isSafeInteger(base) || discount < 0 || discount > base) throw new Error("Snapshot dos itens não confere com o rateio.");
  // Rateio cumulativo limita cada parcela ao item e conserva exatamente o desconto do grupo.
  let accumulated = 0n, allocated = 0n;
  for (const item of items) {
    accumulated += BigInt(item.gross - item.itemDiscount);
    const next = base ? (BigInt(discount) * accumulated * 2n + BigInt(base)) / (BigInt(base) * 2n) : 0n;
    item.orderDiscount = Number(next - allocated); allocated = next;
  }
  return items;
}

function activeInvoices(data: Database, orderId: string) {
  return data.finance.invoices.filter((invoice) => !invoice.canceled && invoice.orders.some((item) => item.orderId === orderId));
}

export function salesOrderInvoices(data: Database, orderId: string) {
  return activeInvoices(data, orderId);
}

export function serviceOrderInvoices(data: Database, orderId: string) {
  return activeInvoices(data, orderId);
}

export function previewSalesOrderBilling(data: Database, orderId: string) {
  const order = data.salesOrders.find((item) => item.id === orderId);
  if (!order) throw new Error("Pedido de venda não encontrado.");
  if (order.status === "Cancelado") throw new Error("Pedidos cancelados não geram contas.");
  const client = data.clients.find((item) => item.id === order.clientId);
  if (!client) throw new Error("Cliente do pedido não encontrado.");
  const lineTotal = (kind: "produto" | "servico") => order.items.filter((item) => item.kind === kind)
    .reduce((sum, item) => sum + salesOrderLineTotal(item), 0);
  const products = lineTotal("produto");
  const services = lineTotal("servico") + order.shippingCost + order.otherExpenses;
  const base = products + services;
  if (order.discount > base) throw new Error("Confira os valores e descontos do pedido antes de lançar as contas.");
  // Mesmo rateio proporcional das OS: o restante do desconto fica com os serviços.
  const productDiscount = base ? Number((BigInt(order.discount) * BigInt(products) * 2n + BigInt(base)) / (BigInt(base) * 2n)) : 0;
  const allocation = { products: products - productDiscount, services: services - (order.discount - productDiscount) };
  const previous = activeInvoices(data, order.id).flatMap((invoice) => invoice.orders).find((item) => item.orderId === order.id)?.allocation;
  const effective = previous ?? allocation;
  const billed = new Set(activeInvoices(data, order.id).map((invoice) => invoice.kind));
  const preview = billingKinds.filter((kind) => !billed.has(kind)).map((kind) => {
    const amount = kind === "Produtos" ? effective.products : effective.services;
    const items: BillingItem[] = order.items.filter((item) => item.kind === (kind === "Produtos" ? "produto" : "servico")).map((item) => {
      const gross = Math.round(item.quantity * item.price);
      return { id: `item:${item.id}`, source: "item", kind: item.kind, referenceId: item.referenceId, name: item.name,
        quantity: item.quantity, price: item.price, gross, itemDiscount: gross - salesOrderLineTotal(item), orderDiscount: 0 };
    });
    if (kind === "Serviços") {
      if (order.shippingCost > 0) items.push({ id: "cost:frete", source: "cost", kind: "servico", name: "Frete", quantity: 1,
        price: order.shippingCost, gross: order.shippingCost, itemDiscount: 0, orderDiscount: 0 });
      if (order.otherExpenses > 0) items.push({ id: "cost:outras-despesas", source: "cost", kind: "servico", name: "Outras despesas", quantity: 1,
        price: order.otherExpenses, gross: order.otherExpenses, itemDiscount: 0, orderDiscount: 0 });
    }
    return { kind, clientId: client.id, clientName: client.name, amount,
      orders: [{ orderId: order.id, code: order.code, title: "Pedido de venda", amount, allocation: effective,
        items: amount > 0 ? distributeOrderDiscount(items, amount) : items }] };
  }).filter((group) => group.amount > 0);
  return preview;
}

export function billSalesOrder(data: Database, orderId: string, options: Partial<Record<BillingKind, BillingTerms>>,
  expected?: ReturnType<typeof previewSalesOrderBilling>) {
  const preview = previewSalesOrderBilling(data, orderId);
  if (!preview.length) throw new Error("Não há valores pendentes para lançar contas neste pedido.");
  if (expected && JSON.stringify(expected) !== JSON.stringify(preview))
    throw new Error("Os valores do pedido mudaram. Reabra o lançamento de contas para conferir.");
  if (Object.keys(options).length !== preview.length || preview.some((item) => !options[item.kind]))
    throw new Error("Informe o pagamento separado para cada grupo de produtos e serviços.");
  const invoices: Invoice[] = [];
  const entries: FinanceEntry[] = [];
  for (const group of preview) {
    const terms = options[group.kind]!;
    activeAccount(data, terms.accountId);
    if (terms.paymentMethod !== "Pix" && terms.paymentMethod !== "Boleto")
      throw new Error("Escolha Boleto ou Pix para cada grupo.");
    const invoice: Invoice = { ...group, id: makeId(), createdOn: localDay(), canceled: false };
    invoices.push(invoice);
    entries.push(financeEntrySchema.parse({
      id: makeId(), kind: "Receber", party: group.clientName, clientId: group.clientId,
      description: `${group.kind} · Pedido: ${group.orders[0].code}`, amount: group.amount,
      issuedOn: invoice.createdOn, ...terms, invoiceId: invoice.id,
    }));
  }
  return validateDatabase({ ...data, finance: { ...data.finance, invoices: [...data.finance.invoices, ...invoices], entries: [...data.finance.entries, ...entries] } });
}

export function reverseSalesOrderBilling(data: Database, orderId: string) {
  return reverseBilling(data, orderId, "Este pedido não possui contas lançadas.");
}

/** Estorna as contas da OS; um faturamento agrupado é cancelado inteiro, liberando todas as OS dele. */
export function reverseOrderBilling(data: Database, orderId: string) {
  return reverseBilling(data, orderId, "Esta OS não possui contas lançadas.");
}

function reverseBilling(data: Database, orderId: string, missing: string) {
  const invoices = activeInvoices(data, orderId);
  if (!invoices.length) throw new Error(missing);
  let result = data;
  for (const invoice of invoices) {
    const entries = result.finance.entries.filter((item) => item.invoiceId === invoice.id);
    if (!entries.length) throw new Error("Conta a receber do pedido não encontrada.");
    if (entries.some((entry) => entry.settlements.some((item) => !item.reversed)))
      throw new Error("Estorne os recebimentos das contas antes de estornar o lançamento.");
    result = cancelFinanceEntry(result, entries[0].id);
  }
  return result;
}

export function pendingBillingValues(data: Database, order: Database["orders"][number]) {
  const invoices = activeInvoices(data, order.id);
  const allocation = invoices.flatMap((invoice) => invoice.orders).find((item) => item.orderId === order.id)?.allocation
    ?? splitBillingValues(orderBillingDetails(data, order));
  const billed = (kind: BillingKind) => invoices.some((invoice) => invoice.kind === kind || invoice.kind === "Legado");
  return { products: billed("Produtos") ? 0 : allocation.products, services: billed("Serviços") ? 0 : allocation.services };
}

export function pendingBillingOrders(data: Database) {
  return data.orders.filter((order) => {
    if (order.status !== "Finalizada" || getOrderDetails(order).archived) return false;
    const pending = pendingBillingValues(data, order);
    return pending.products + pending.services > 0;
  });
}

export function entryBalance(entry: FinanceEntry) {
  return entry.amount - (entry.retention?.withheld ?? 0) -
    entry.settlements.filter((item) => !item.reversed).reduce((sum, item) => sum + item.amount, 0) -
    (entry.purchaseReturnOffsets ?? []).reduce((sum, item) => sum + item.amount, 0);
}
export function purchaseReturnOffsetTotal(entry: FinanceEntry) {
  return (entry.purchaseReturnOffsets ?? []).reduce((sum, item) => sum + item.amount, 0);
}
export function applyFinanceRetention(data: Database, entryId: string, input: z.infer<typeof fiscalRetentionSchema>, expected: FinanceEntry) {
  const retention = fiscalRetentionSchema.parse(input);
  const entry = data.finance.entries.find((entry) => entry.id === entryId);
  if (!entry || entry.canceled || JSON.stringify(entry) !== JSON.stringify(expected))
    throw new Error("Conta alterada durante a conciliação. Atualize e confira novamente.");
  if (entry.settlements.some((item) => !item.reversed)) throw new Error("Estorne as baixas antes de conciliar retenções.");
  if (entry.amount !== retention.invoiceAmount) throw new Error("Valor bruto diferente da memória confirmada.");
  return validateDatabase({ ...data, finance: { ...data.finance,
    entries: data.finance.entries.map((item) => item.id === entryId ? { ...item, retention } : item) } });
}
export function clearFinanceRetention(data: Database, entryId: string, calculationId: string, expected: FinanceEntry) {
  const entry = data.finance.entries.find((item) => item.id === entryId);
  if (!entry || entry.canceled || JSON.stringify(entry) !== JSON.stringify(expected) || entry.retention?.calculationId !== calculationId)
    throw new Error("Conta alterada durante a remoção. Atualize e confira novamente.");
  if (entry.settlements.some((item) => !item.reversed)) throw new Error("Estorne as baixas antes de remover retenções.");
  return validateDatabase({ ...data, finance: { ...data.finance, entries: data.finance.entries.map((item) => {
    if (item.id !== entryId) return item;
    const { retention: _retention, ...withoutRetention } = item;
    return withoutRetention;
  }) } });
}

export function entryStatus(entry: FinanceEntry, today = localDay()) {
  return entry.canceled ? "Cancelada" : entryBalance(entry) === 0 ? (entry.kind === "Receber" ? "Recebida" :
    purchaseReturnOffsetTotal(entry) > 0 && !entry.settlements.some((item) => !item.reversed) ? "Compensada" : "Paga")
    : entry.dueOn < today ? "Atrasada" : entry.settlements.some((item) => !item.reversed) ? "Parcial" : "Em aberto";
}

function activeAccount(data: Database, id: string) {
  if (!data.finance.accounts.some((item) => item.id === id && item.active))
    throw new Error("Selecione uma conta bancária ativa.");
}

export function saveBankAccount(data: Database, input: BankAccount) {
  const account = bankAccountSchema.parse(input);
  if (data.finance.accounts.some((item) => item.id !== account.id && item.name.toLocaleLowerCase("pt-BR") === account.name.toLocaleLowerCase("pt-BR")))
    throw new Error("Já existe uma conta com este nome.");
  return validateDatabase({ ...data, finance: { ...data.finance, accounts: [...data.finance.accounts.filter((item) => item.id !== account.id), account] } });
}

export function saveFinanceEntry(data: Database, input: FinanceEntry) {
  const entry = financeEntrySchema.parse(input);
  if (data.finance.entries.some((item) => item.id === entry.id))
    throw new Error("Esta conta já foi cadastrada.");
  if (entry.invoiceId || entry.settlements.length || entry.canceled || entry.retention || entry.installment || entry.recurrence ||
    entry.purchaseId || entry.purchaseReturnCreditId || entry.purchaseReturnOffsets?.length)
    throw new Error("Uma nova conta deve iniciar em aberto e sem faturamento manual.");
  activeAccount(data, entry.accountId);
  return validateDatabase({ ...data, finance: { ...data.finance, entries: [...data.finance.entries, entry] } });
}

export function previewBilling(data: Database, ids: string[]) {
  if (!ids.length || new Set(ids).size !== ids.length) throw new Error("Selecione as OS para faturar.");
  const available = pendingBillingOrders(data);
  const orders = ids.map((id) => {
    const order = available.find((item) => item.id === id);
    if (!order) throw new Error("Uma OS não está mais disponível para faturamento. Atualize a seleção.");
    return order;
  });
  if (orders.some((order) => order.clientId !== orders[0].clientId))
    throw new Error("Agrupe somente OS do mesmo cliente.");
  if (orders.some((order) => getOrderDetails(order).travel?.tollsConfirmed === false))
    throw new Error("Confirme os pedágios pendentes na OS antes de faturar.");
  const client = data.clients.find((item) => item.id === orders[0].clientId);
  if (!client) throw new Error("Cliente indisponível.");
  const snapshots = orders.map((order) => {
    const allocation = splitBillingValues(orderBillingDetails(data, order));
    const invoices = activeInvoices(data, order.id);
    const previous = invoices.flatMap((invoice) => invoice.orders).find((item) => item.orderId === order.id)?.allocation;
    if (previous && (previous.products !== allocation.products || previous.services !== allocation.services))
      throw new Error(`Os valores da ${order.code} mudaram após faturamento parcial. Estorne as baixas e cancele os dois grupos para refazer o rateio.`);
    return { order, allocation, invoices };
  });
  const preview = billingKinds.map((kind) => {
    const items = snapshots.filter(({ invoices }) => !invoices.some((invoice) => invoice.kind === kind || invoice.kind === "Legado"))
      .map(({ order, allocation }) => {
        const amount = kind === "Produtos" ? allocation.products : allocation.services;
        return { orderId: order.id, code: order.code, title: order.title, allocation, amount,
          items: billingItemSnapshots(orderBillingDetails(data, order), kind, amount) };
      }).filter((item) => item.amount > 0);
    return { kind, clientId: client.id, clientName: client.name, orders: items, amount: items.reduce((sum, item) => sum + item.amount, 0) };
  }).filter((item) => item.amount > 0);
  if (!preview.length) throw new Error("O total do faturamento deve ser maior que zero. Confira os valores das OS.");
  if (snapshots.some(({ order }) => !preview.some((group) => group.orders.some((item) => item.orderId === order.id))))
    throw new Error("Uma OS selecionada está sem valor a faturar. Confira a seleção.");
  return preview;
}

export function billOrders(data: Database, ids: string[], options: Partial<Record<BillingKind, BillingTerms>>, expected?: ReturnType<typeof previewBilling>) {
  const preview = previewBilling(data, ids);
  if (expected && JSON.stringify(expected) !== JSON.stringify(preview))
    throw new Error("Os valores ou grupos mudaram. Reabra o faturamento para conferir.");
  if (Object.keys(options).length !== preview.length || preview.some((item) => !options[item.kind]))
    throw new Error("Informe o pagamento separado para cada grupo de produtos e serviços.");
  const invoices: Invoice[] = [];
  const entries: FinanceEntry[] = [];
  for (const group of preview) {
    const terms = options[group.kind];
    if (!terms) throw new Error("Informe o pagamento separado para cada grupo.");
    activeAccount(data, terms.accountId);
    if (terms.paymentMethod !== "Pix" && terms.paymentMethod !== "Boleto")
      throw new Error("Escolha Boleto ou Pix para cada grupo.");
    const invoice: Invoice = { ...group, id: makeId(), createdOn: localDay(), canceled: false };
    const entry = financeEntrySchema.parse({
      id: makeId(), kind: "Receber", party: group.clientName, clientId: group.clientId,
      description: `${group.kind} · OS: ${group.orders.map((item) => item.code).join(", ")}`, amount: group.amount,
      issuedOn: invoice.createdOn, ...terms, invoiceId: invoice.id,
    });
    invoices.push(invoice);
    entries.push(entry);
  }
  return validateDatabase({ ...data, finance: { ...data.finance, invoices: [...data.finance.invoices, ...invoices], entries: [...data.finance.entries, ...entries] } });
}

export function settleFinanceEntry(data: Database, id: string, input: Omit<FinanceEntry["settlements"][number], "reversed">, confirmedAdjustment = false) {
  const settlement = financeSettlementSchema.parse({ ...input, reversed: false });
  const entry = data.finance.entries.find((item) => item.id === id);
  if (!entry || entry.canceled) throw new Error("Conta indisponível para baixa.");
  if (settlement.adjustment && !confirmedAdjustment) throw new Error("Confirme o principal, os ajustes e o valor efetivo da baixa.");
  if (settlement.adjustment && (entry.invoiceId || entry.retention))
    throw new Error("Ajustes de baixa estão disponíveis somente para contas manuais sem retenções ou faturamento de OS.");
  if (settlement.date > localDay()) throw new Error("A data da baixa não pode estar no futuro.");
  activeAccount(data, settlement.accountId);
  if (settlement.amount > entryBalance(entry)) throw new Error("O valor da baixa excede o saldo da conta.");
  const updated = financeEntrySchema.parse({ ...entry, settlements: [...entry.settlements, settlement] });
  return validateDatabase({ ...data, finance: { ...data.finance, entries: data.finance.entries.map((item) => item.id === id ? updated : item) } });
}

export function reverseSettlement(data: Database, entryId: string, settlementId: string) {
  const entry = data.finance.entries.find((item) => item.id === entryId);
  if (!entry || !entry.settlements.some((item) => item.id === settlementId && !item.reversed)) throw new Error("Baixa indisponível para estorno.");
  return validateDatabase({ ...data, finance: { ...data.finance, entries: data.finance.entries.map((item) => item.id === entryId
    ? { ...item, settlements: item.settlements.map((settlement) => settlement.id === settlementId ? { ...settlement, reversed: true } : settlement) } : item) } });
}

export function cancelFinanceEntry(data: Database, id: string, expected?: { entry: FinanceEntry; invoice?: Invoice }) {
  const entry = data.finance.entries.find((item) => item.id === id);
  if (expected && (JSON.stringify(entry) !== JSON.stringify(expected.entry) ||
    JSON.stringify(data.finance.invoices.find((item) => item.id === entry?.invoiceId)) !== JSON.stringify(expected.invoice)))
    throw new Error("Conta alterada durante a verificação. Cancelamento pode estar reservado no backend; atualize e retente sem recriar o título.");
  if (!entry || entry.canceled) throw new Error("Conta indisponível para cancelamento.");
  // Parcelas de um mesmo faturamento são canceladas juntas, como o próprio faturamento.
  const group = entry.invoiceId ? data.finance.entries.filter((item) => item.invoiceId === entry.invoiceId) : [entry];
  if (group.some((item) => item.settlements.some((settlement) => !settlement.reversed)))
    throw new Error("Estorne as baixas antes de cancelar a conta.");
  const ids = new Set(group.map((item) => item.id));
  return validateDatabase({ ...data, finance: { ...data.finance,
    entries: data.finance.entries.map((item) => ids.has(item.id) ? { ...item, canceled: true } : item),
    invoices: data.finance.invoices.map((item) => item.id === entry.invoiceId ? { ...item, canceled: true } : item),
  } });
}
