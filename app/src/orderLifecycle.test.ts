import { describe, expect, it } from "vitest";
import { changeOrderStatus, convertQuote, demoDatabase, getOrderDetails, nextDocumentCode, validateDatabase } from "./domain";
import { cancelOrder, deleteOrder, orderDeletionBlocker, orderDisplaySituation, reopenOrder } from "./orderLifecycle";

function quoteOrder() {
  const data = demoDatabase();
  data.quotes[0].status = "Aprovado";
  const converted = convertQuote(validateDatabase(data), data.quotes[0].id);
  return { data: converted, orderId: converted.quotes[0].orderId, quoteId: converted.quotes[0].id };
}

describe("cancelar OS", () => {
  it("arquiva com motivo, libera o orçamento e reabre restaurando o vínculo", () => {
    const { data, orderId, quoteId } = quoteOrder();
    expect(() => cancelOrder(data, orderId, " ")).toThrow("motivo");
    const cancelled = cancelOrder(data, orderId, "Cliente desistiu");
    const order = cancelled.orders.find((item) => item.id === orderId)!;
    expect(getOrderDetails(order)).toMatchObject({ archived: true, cancellation: { reason: "Cliente desistiu", quoteId } });
    expect(orderDisplaySituation(order)).toBe("Cancelada");
    expect(cancelled.quotes[0].orderId).toBe("");
    const reopened = reopenOrder(cancelled, orderId);
    const restored = reopened.orders.find((item) => item.id === orderId)!;
    expect(getOrderDetails(restored).archived).toBe(false);
    expect(getOrderDetails(restored).cancellation).toBeUndefined();
    expect(reopened.quotes[0].orderId).toBe(orderId);
  });

  it("não restaura o vínculo se o orçamento já gerou outra OS", () => {
    const { data, orderId, quoteId } = quoteOrder();
    const regenerated = convertQuote(cancelOrder(data, orderId, "Duplicada"), quoteId);
    const reopened = reopenOrder(regenerated, orderId);
    expect(reopened.quotes[0].orderId).not.toBe(orderId);
    expect(reopened.orders.find((item) => item.id === orderId)!.history.at(-1)?.description).toContain("vínculo não restaurado");
  });

  it("recusa OS finalizada ou com atendimento em andamento", () => {
    const { data, orderId } = quoteOrder();
    expect(() => cancelOrder(changeOrderStatus(data, orderId, "Em atendimento"), orderId, "Teste")).toThrow("Em aberto");
  });
});

describe("excluir OS", () => {
  it("apaga OS sem histórico, libera o orçamento e não reaproveita o número", () => {
    const { data, orderId } = quoteOrder();
    const code = data.orders.find((item) => item.id === orderId)!.code;
    const deleted = deleteOrder(data, orderId);
    expect(deleted.orders.some((item) => item.id === orderId)).toBe(false);
    expect(deleted.quotes[0].orderId).toBe("");
    expect(nextDocumentCode(deleted, "OS")).not.toBe(code);
    expect(nextDocumentCode(deleted, "OS")).toBe(`OS-${String(Number(code.slice(3)) + 1).padStart(4, "0")}`);
  });

  it("bloqueia OS que já teve atendimento", () => {
    const { data, orderId } = quoteOrder();
    const started = changeOrderStatus(data, orderId, "Em atendimento");
    expect(orderDeletionBlocker(started, orderId)).toContain("Cancelar OS");
    expect(() => deleteOrder(started, orderId)).toThrow("Cancelar OS");
  });
});
