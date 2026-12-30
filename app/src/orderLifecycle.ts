import { getOrderDetails, makeId, orderSituation, validateDatabase, type Database, type Order } from "./domain";
import { preferenceNumber } from "./preferences";

const nextOrderNumberKey = "os.proximoNumero";

export function orderCancelled(order: Pick<Order, "details">) {
  return Boolean(order.details?.cancellation);
}

/** Situação mostrada nas telas: cancelamento e arquivamento têm prioridade sobre a situação do Bling. */
export function orderDisplaySituation(order: Pick<Order, "status" | "details">) {
  if (order.details?.cancellation) return "Cancelada";
  if (order.details?.archived) return "Arquivada";
  return orderSituation(order);
}

function activeFiscalDocument(data: Database, orderId: string, includeCancelled: boolean) {
  return [...data.serviceInvoices, ...data.outgoingInvoices]
    .some((invoice) => invoice.serviceOrderId === orderId && (includeCancelled || invoice.status !== "Cancelada"));
}

function historyEntry(description: string) {
  return { id: makeId(), at: new Date().toISOString(), description };
}

export function cancelOrder(data: Database, orderId: string, reason: string): Database {
  const order = data.orders.find((item) => item.id === orderId);
  if (!order) throw new Error("OS não encontrada.");
  const details = getOrderDetails(order);
  if (details.cancellation) throw new Error("Esta OS já está cancelada.");
  const motive = reason.trim();
  if (motive.length < 3) throw new Error("Informe o motivo do cancelamento.");
  if (order.status === "Finalizada") throw new Error("OS finalizada não pode ser cancelada.");
  if (order.status !== "Aberta")
    throw new Error("O atendimento desta OS já começou. Volte a situação para Em aberto (isso libera as peças reservadas) antes de cancelar.");
  if (activeFiscalDocument(data, orderId, false))
    throw new Error("Há nota fiscal ativa vinculada a esta OS. Cancele a nota antes de cancelar a OS.");
  const quote = data.quotes.find((item) => item.orderId === orderId);
  const salesOrder = data.salesOrders.find((item) => item.serviceOrderId === orderId);
  const freed = [quote?.code, salesOrder?.code].filter(Boolean).join(" e ");
  return validateDatabase({
    ...data,
    orders: data.orders.map((item) => item.id === orderId ? {
      ...item,
      details: {
        ...details, archived: true,
        cancellation: {
          at: new Date().toISOString(), reason: motive,
          ...(quote ? { quoteId: quote.id } : {}), ...(salesOrder ? { salesOrderId: salesOrder.id } : {}),
        },
      },
      history: [...item.history, historyEntry(`OS cancelada: ${motive}${freed ? ` (${freed} liberado para nova OS)` : ""}`)],
    } : item),
    quotes: data.quotes.map((item) => item.id === quote?.id ? { ...item, orderId: "" } : item),
    salesOrders: data.salesOrders.map((item) => item.id === salesOrder?.id ? { ...item, serviceOrderId: "" } : item),
  });
}

/** Desfaz o cancelamento; os vínculos só voltam se o orçamento/pedido não tiver gerado outra OS nesse meio-tempo. */
export function reopenOrder(data: Database, orderId: string): Database {
  const order = data.orders.find((item) => item.id === orderId);
  if (!order) throw new Error("OS não encontrada.");
  const details = getOrderDetails(order);
  const cancellation = details.cancellation;
  if (!cancellation) throw new Error("Esta OS não está cancelada.");
  const quote = data.quotes.find((item) => item.id === cancellation.quoteId);
  const salesOrder = data.salesOrders.find((item) => item.id === cancellation.salesOrderId);
  const relinkQuote = quote && !quote.orderId ? quote : undefined;
  const relinkSale = salesOrder && !salesOrder.serviceOrderId && salesOrder.status !== "Cancelado" ? salesOrder : undefined;
  const lost = [quote && !relinkQuote ? quote.code : "", salesOrder && !relinkSale ? salesOrder.code : ""].filter(Boolean);
  const { cancellation: _removed, ...kept } = details;
  return validateDatabase({
    ...data,
    orders: data.orders.map((item) => item.id === orderId ? {
      ...item,
      details: { ...kept, archived: false, situation: undefined },
      history: [...item.history, historyEntry(`OS reaberta${lost.length ? ` (${lost.join(" e ")} já possui outra OS; vínculo não restaurado)` : ""}`)],
    } : item),
    quotes: data.quotes.map((item) => item.id === relinkQuote?.id ? { ...item, orderId } : item),
    salesOrders: data.salesOrders.map((item) => item.id === relinkSale?.id ? { ...item, serviceOrderId: orderId } : item),
  });
}

/** Motivo que impede excluir a OS; vazio quando ela não tem atendimento, estoque, cobrança nem nota fiscal. */
export function orderDeletionBlocker(data: Database, orderId: string): string {
  const order = data.orders.find((item) => item.id === orderId);
  if (!order) return "OS não encontrada.";
  const details = getOrderDetails(order);
  if (order.status !== "Aberta" || details.activities.length)
    return "Esta OS já teve atendimento registrado. Use Cancelar OS para manter o histórico.";
  if (data.inventory?.reservations.some((item) => item.orderId === orderId))
    return "Esta OS tem movimentação de peças no estoque. Use Cancelar OS para manter o histórico.";
  if (data.finance.invoices.some((invoice) => invoice.orders.some((item) => item.orderId === orderId)) ||
    data.contractCharges.some((charge) => charge.serviceOrderId === orderId))
    return "Esta OS já tem cobrança lançada. Use Cancelar OS para manter o histórico.";
  if (activeFiscalDocument(data, orderId, true))
    return "Esta OS tem nota fiscal vinculada. Use Cancelar OS para manter o histórico.";
  return "";
}

export function deleteOrder(data: Database, orderId: string): Database {
  const blocker = orderDeletionBlocker(data, orderId);
  if (blocker) throw new Error(blocker);
  const order = data.orders.find((item) => item.id === orderId)!;
  // O número excluído nunca é reaproveitado: o "Próximo número" das Preferências passa a ficar acima dele.
  const deletedNumber = Number(order.code.replace("OS-", "")) || 0;
  const preferences = data.settings.preferences ?? {};
  const nextNumber = Math.max(preferenceNumber(preferences, nextOrderNumberKey), deletedNumber + 1);
  return validateDatabase({
    ...data,
    settings: { ...data.settings, preferences: { ...preferences, [nextOrderNumberKey]: String(nextNumber) } },
    orders: data.orders.filter((item) => item.id !== orderId),
    quotes: data.quotes.map((item) => item.orderId === orderId ? { ...item, orderId: "" } : item),
    salesOrders: data.salesOrders.map((item) => item.serviceOrderId === orderId ? { ...item, serviceOrderId: "" } : item),
  });
}
