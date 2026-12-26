import { describe, expect, it } from "vitest";
import { demoDatabase } from "./domain";
import type { FinanceEntry } from "./financeSchema";
import { emptyAccountFilter, filterAccounts, lateCharges, whatsappLink } from "./financeAccountsView";
import { fillTemplate, preferenceText, preferenceToggle } from "./preferences";

const entry = (patch: Partial<FinanceEntry>): FinanceEntry => ({
  id: "e1", kind: "Receber", party: "Cliente Teste", description: "Serviço", amount: 120000, issuedOn: "2026-01-01",
  dueOn: "2026-01-10", accountId: "bank", paymentMethod: "Boleto", canceled: false, settlements: [], ...patch,
});

describe("financeAccountsView", () => {
  it("calcula juros pro rata e multa única como o Bling", () => {
    const late = entry({ details: { monthlyInterestBasisPoints: 100, lateFineBasisPoints: 200 } as FinanceEntry["details"] });
    expect(lateCharges(late, "2026-02-18")).toEqual({ days: 39, balance: 120000, interest: 1560, fine: 2400, total: 123960 });
    expect(lateCharges(late, "2026-01-10").total).toBe(120000);
  });

  it("filtra Em aberto incluindo atrasadas e separa liquidadas e canceladas", () => {
    const data = demoDatabase();
    data.finance.entries = [
      entry({ id: "late", dueOn: "2026-01-01" }),
      entry({ id: "open", dueOn: "2026-03-01" }),
      entry({ id: "canceled", canceled: true }),
      entry({ id: "paid", settlements: [{ id: "s1", date: "2026-01-10", amount: 120000, accountId: "bank", reversed: false }] }),
      entry({ id: "payable", kind: "Pagar" }),
    ];
    const ids = (option: ReturnType<typeof emptyAccountFilter>["option"]) =>
      filterAccounts(data, { ...emptyAccountFilter("Receber"), option }, "2026-02-01").map((item) => item.id);
    expect(ids("Em aberto")).toEqual(["late", "open"]);
    expect(ids("Atrasadas")).toEqual(["late"]);
    expect(ids("Liquidadas")).toEqual(["paid"]);
    expect(ids("Canceladas")).toEqual(["canceled"]);
  });

  it("usa a mensagem de cobrança das preferências no WhatsApp", () => {
    const data = demoDatabase();
    data.settings.preferences = { "receber.cobranca.mensagem": "Oi {cliente}, valor {valor}" };
    const link = whatsappLink(data, entry({ dueOn: "2030-01-01" }), "2026-01-01");
    expect(decodeURIComponent(link.split("text=")[1])).toMatch(/^Oi Cliente Teste, valor R\$\s1\.200,00$/);
  });
});

describe("preferences", () => {
  it("devolve o padrão quando a preferência não foi salva", () => {
    expect(preferenceToggle({}, "receber.reciboCabecalho")).toBe(false);
    expect(preferenceToggle({ "receber.reciboCabecalho": true }, "receber.reciboCabecalho")).toBe(true);
    expect(preferenceText({ "vendas.observacaoPadrao": "Garantia 90 dias" }, "vendas.observacaoPadrao")).toBe("Garantia 90 dias");
  });

  it("preenche variáveis do modelo", () => {
    expect(fillTemplate("{a} e {b} {c}", { a: "1", b: "2" })).toBe("1 e 2 {c}");
  });
});
