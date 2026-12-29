import { describe, expect, it } from "vitest";
import {
  changeOrderStatus,
  changeQuoteStatus,
  cancelSalesOrder,
  changeSalesOrderStatus,
  createServiceOrderFromSalesOrder,
  postSalesOrderStock,
  reverseSalesOrderStock,
  salesOrderEditable,
  convertQuoteToSalesOrder,
  appendActivity,
  activityTotals,
  associateQuote,
  getOrderDetails,
  orderPending,
  orderValues,
  orderMargin,
  updateOrderDetails,
  replicateOrder,
  rescheduleOrder,
  convertQuote,
  demoDatabase,
  emptyDatabase,
  countStock,
  moveStock,
  createStockLocation,
  setDefaultStockLocation,
  stockAvailable,
  stockLocationBalance,
  stockReserved,
  salesOrderTotal,
  saveSalesOrderDraft,
  transferStock,
  reversibleConsumptionItems,
  reverseOrderConsumption,
  shiftDay,
  subtotal,
  total,
  copyQuoteItemsToOrder,
  quoteItemsMissingOnOrder,
  validateDatabase,
  otherExpenseServiceId,
  withOtherExpenseService,
} from "./domain";
import { billSalesOrder, pendingBillingOrders, previewBilling, previewSalesOrderBilling, reverseSalesOrderBilling, salesOrderInvoices, saveBankAccount } from "./finance";
import { nfseDraftFromServiceOrder } from "./serviceInvoices";

describe("dados locais", () => {
  it("valida a base de demonstracao", () =>
    expect(validateDatabase(demoDatabase()).version).toBe(1));
  it("cria uma base de empresa vazia para o primeiro acesso cloud", () => {
    const data = emptyDatabase("Empresa de teste", "admin@example.test");
    expect(data).toMatchObject({
      clients: [],
      equipment: [],
      products: [],
      services: [],
      orders: [],
      quotes: [],
      movements: [],
      expenses: [],
      settings: {
        company: "Empresa de teste",
        technician: "admin@example.test",
        kilometerRate: 0,
      },
    });
  });
  it("mantem os dados consultados pelo CNPJ no perfil da empresa", () => {
    const registration = {
      cnpj: "11222333000181",
      legalName: "Empresa Exemplo LTDA",
      tradeName: "Exemplo",
      registrationStatus: "Ativa",
      openingDate: "2020-01-02",
      address: "Rua das Flores, 10",
      addressDetails: {
        street: "Rua das Flores", number: "10", complement: "", district: "Centro",
        postalCode: "01001000", municipality: "3550308", city: "São Paulo", state: "SP",
      },
      phone: "1133334444",
      email: "contato@example.test",
      stateRegistrations: [{ state: "SC", number: "123456789", active: true }],
      mainCnae: "1234567",
      mainCnaeDescription: "Atividade principal",
      secondaryCnaes: ["7654321 - Atividade secundária"],
      legalNature: "Sociedade Empresária Limitada",
      companySize: "Microempresa",
      simpleNationalOptIn: true,
      meiOptIn: false,
      raw: { cnae_fiscal: 1234567 },
    };
    const data = emptyDatabase(
      registration.tradeName,
      "admin@example.test",
      registration,
    );
    expect(data.settings).toMatchObject({
      cnpj: "11222333000181",
      legalName: "Empresa Exemplo LTDA",
      tradeName: "Exemplo",
      registrationStatus: "Ativa",
      openingDate: "2020-01-02",
      address: "Rua das Flores, 10",
      addressDetails: {
        street: "Rua das Flores", number: "10", complement: "", district: "Centro",
        postalCode: "01001000", municipality: "3550308", city: "São Paulo", state: "SP",
      },
      phone: "1133334444",
      email: "contato@example.test",
      stateRegistrations: [{ state: "SC", number: "123456789", active: true }],
      mainCnae: "1234567",
      mainCnaeDescription: "Atividade principal",
      secondaryCnaes: ["7654321 - Atividade secundária"],
      legalNature: "Sociedade Empresária Limitada",
      companySize: "Microempresa",
      simpleNationalOptIn: true,
      meiOptIn: false,
      registrationData: { cnae_fiscal: 1234567 },
    });
  });
  it("rejeita referencias de cliente inexistente", () => {
    const data = demoDatabase();
    data.orders[0].clientId = "inexistente";
    expect(() => validateDatabase(data)).toThrow("cliente ou equipamento");
  });
  it("rejeita IDs duplicados em uma importacao", () => {
    const data = demoDatabase();
    data.clients.push(data.clients[0]);
    expect(() => validateDatabase(data)).toThrow("duplicados");
  });
  it("rejeita datas impossiveis", () => {
    const data = demoDatabase();
    data.orders[0].date = "2026-02-30";
    expect(() => validateDatabase(data)).toThrow();
  });
  it("avanca a data entre meses", () =>
    expect(shiftDay("2026-01-31", 1)).toBe("2026-02-01"));
});
describe("mais informacoes da OS", () => {
  it("impede finalizacao manual enquanto a atividade continua aberta", () => {
    const data = demoDatabase();
    const checked = appendActivity(data, data.orders[0].id, {
      id: "checkin",
      kind: "Check-in",
      at: "2026-10-01T09:00:00Z",
      technician: "QA",
      reason: "",
      justification: "",
      origin: "Web local",
    });
    expect(() =>
      changeOrderStatus(checked, data.orders[0].id, "Finalizada"),
    ).toThrow("check-out");
  });
  it("replica orientacoes sem reaproveitar relato, respostas ou execucao", () => {
    const data = demoDatabase();
    data.orders[0].details = {
      ...getOrderDetails(data.orders[0]),
      report: "Relato anterior",
    };
    const result = replicateOrder(
      data,
      data.orders[0].id,
      "2026-10-10",
      "10:00",
    );
    const copy = result.orders.at(-1)!;
    expect(copy.status).toBe("Aberta");
    expect(copy.notes).toBe(data.orders[0].notes);
    expect(getOrderDetails(copy).report).toBe("");
    expect(getOrderDetails(copy).activities).toEqual([]);
  });
  it("abre registros antigos sem detalhes sem perda de dados", () => {
    const data = demoDatabase();
    expect(getOrderDetails(data.orders[0]).attachments).toEqual([]);
    expect(
      validateDatabase(JSON.parse(JSON.stringify(data))).orders[0].notes,
    ).toBe(data.orders[0].notes);
  });
  it("persiste relato independente das orientacoes", () => {
    const data = demoDatabase();
    const updated = updateOrderDetails(
      data,
      data.orders[0].id,
      (details) => ({ ...details, report: "Revisao executada" }),
      "Relato atualizado",
    );
    expect(updated.orders[0].notes).toBe(data.orders[0].notes);
    expect(getOrderDetails(updated.orders[0]).report).toBe("Revisao executada");
  });
  it("identifica perguntas obrigatorias sem resposta e pendencias manuais", () => {
    const order = demoDatabase().orders[0];
    order.details = {
      ...getOrderDetails(order),
      checklists: [
        {
          id: "check",
          title: "Inspecao",
          equipmentId: "",
          questions: [
            {
              id: "question",
              label: "Estado",
              kind: "Texto",
              required: true,
              options: [],
              answer: "",
            },
          ],
        },
      ],
      pending: [{ id: "manual", title: "Aguardar peca", resolved: false }],
    };
    expect(orderPending(order)).toHaveLength(2);
    order.details.checklists[0].questions[0].answer = "Normal";
    order.details.pending[0].resolved = true;
    expect(orderPending(order)).toEqual([]);
  });
  it("calcula custos, descontos de itens e percentual geral em centavos", () => {
    const details = getOrderDetails(demoDatabase().orders[0]);
    details.items = [
      {
        id: "line",
        name: "Peca",
        kind: "produto",
        referenceId: "demo-product-1",
        quantity: 2,
        price: 10000,
        discount: 1000,
      },
    ];
    details.costs = [{ id: "cost", name: "Frete", value: 1000 }];
    details.discountMode = "%";
    details.discount = 10;
    expect(orderValues(details).total).toBe(18000);
  });
  it("bloqueia equipamento de outro cliente", () => {
    const data = demoDatabase();
    expect(() =>
      updateOrderDetails(
        data,
        data.orders[0].id,
        (details) => ({ ...details, equipmentIds: [data.equipment[1].id] }),
        "Associacao",
      ),
    ).toThrow("outro cliente");
  });
  it("calcula deslocamento, pausa e execucao inclusive acima de 24 horas", () => {
    const order = demoDatabase().orders[0];
    const kinds = [
      "Deslocamento",
      "Check-in",
      "Pausa",
      "Retorno",
      "Check-out",
    ] as const;
    const times = [
      "2026-10-01T08:00:00Z",
      "2026-10-01T09:00:00Z",
      "2026-10-01T12:00:00Z",
      "2026-10-01T13:00:00Z",
      "2026-10-02T17:00:00Z",
    ];
    const activities = kinds.map((kind, index) => ({
      id: String(index),
      kind,
      at: times[index],
      technician: order.technician,
      reason: "Almoco",
      justification: "",
      origin: "Web local" as const,
    }));
    expect(activityTotals(activities)).toEqual({
      travel: 3600000,
      pause: 3600000,
      work: 31 * 3600000,
    });
  });
  it("bloqueia check-out sem check-in e pausa sem motivo", () => {
    const data = demoDatabase();
    const activity = {
      id: "activity",
      kind: "Check-out" as const,
      at: "2026-10-01T10:00:00Z",
      technician: "QA",
      reason: "",
      justification: "",
      origin: "Web local" as const,
    };
    expect(() => appendActivity(data, data.orders[0].id, activity)).toThrow(
      "Sequencia",
    );
    const checked = appendActivity(data, data.orders[0].id, {
      ...activity,
      kind: "Check-in",
    });
    expect(() =>
      appendActivity(checked, data.orders[0].id, {
        ...activity,
        id: "pause",
        at: "2026-10-01T11:00:00Z",
        kind: "Pausa",
      }),
    ).toThrow("motivo");
  });
  it("associa orcamento somente a OS do mesmo cliente", () => {
    const data = demoDatabase();
    expect(() =>
      associateQuote(data, data.orders[1].id, data.quotes[0].id),
    ).toThrow("mesmo cliente");
    expect(
      associateQuote(data, data.orders[0].id, data.quotes[0].id).quotes[0]
        .orderId,
    ).toBe(data.orders[0].id);
  });
});
describe("estoque", () => {
  it("registra entrada e saldo sem alterar a base original", () => {
    const data = demoDatabase();
    const result = moveStock(data, data.products[0].id, 3, "Compra");
    expect(result.products[0].stock).toBe(11);
    expect(result.movements[0].balance).toBe(11);
    expect(data.products[0].stock).toBe(8);
  });
  it("bloqueia saida maior que saldo", () => {
    const data = demoDatabase();
    expect(() => moveStock(data, data.products[0].id, -9, "OS")).toThrow(
      "Saldo insuficiente",
    );
  });
  it("exige motivo e quantidade inteira", () => {
    const data = demoDatabase();
    expect(() => moveStock(data, data.products[0].id, 1, "")).toThrow("motivo");
    expect(() => moveStock(data, data.products[0].id, 1.5, "Compra")).toThrow(
      "inteira",
    );
  });
  it("registra contagens e ajusta somente a divergência com justificativa", () => {
    const data = demoDatabase(), product = data.products[0], locationId = data.inventory!.defaultLocationId;
    const counted = countStock(data, product.id, locationId, 6, "Duas peças danificadas no estoque.");
    expect(stockLocationBalance(counted, product.id, locationId)).toBe(6);
    expect(counted.products[0].stock).toBe(6);
    expect(counted.inventory!.counts[0]).toMatchObject({
      productId: product.id, locationId, systemQuantity: 8, countedQuantity: 6,
      reason: "Duas peças danificadas no estoque.",
    });
    expect(counted.movements[0]).toMatchObject({
      delta: -2, source: { type: "inventory", referenceId: counted.inventory!.counts[0].id },
      reason: "Inventário físico: sistema 8, contado 6. Justificativa: Duas peças danificadas no estoque.",
      unitCost: 9500, averageCostBefore: 9500, averageCostAfter: 9500,
    });
    expect(validateDatabase(counted)).toEqual(counted);
  });
  it("audita contagem sem divergência e não permite reduzir peças reservadas", () => {
    const data = demoDatabase(), product = data.products[0], locationId = data.inventory!.defaultLocationId;
    const counted = countStock(data, product.id, locationId, 8, "Contagem cíclica de conferência.");
    expect(counted.inventory!.counts).toHaveLength(1);
    expect(counted.movements[0]).toMatchObject({ delta: 0, balance: 8, source: { type: "inventory" } });
    const order = data.orders[0];
    order.details = { ...getOrderDetails(order), items: [{
      id: "reserved-line", kind: "produto", referenceId: product.id, name: product.name,
      quantity: 4, price: 1000, discount: 0,
    }] };
    const reserved = changeOrderStatus(validateDatabase(data), order.id, "Em atendimento");
    expect(() => countStock(reserved, product.id, locationId, 3, "Conferência com divergência."))
      .toThrow("abaixo das peças reservadas");
  });
  it("rejeita justificativa ausente e histórico de contagem divergente", () => {
    const data = demoDatabase(), product = data.products[0], locationId = data.inventory!.defaultLocationId;
    expect(() => countStock(data, product.id, locationId, 9, " ")).toThrow("justificativa");
    const counted = countStock(data, product.id, locationId, 9, "Contagem física conferida.");
    expect(() => validateDatabase({
      ...counted,
      inventory: {
        ...counted.inventory!,
        counts: counted.inventory!.counts.map((item) => ({ ...item, countedQuantity: 10 })),
      },
    })).toThrow("Inventário físico divergente");
  });
  it("reserva peças ao iniciar e baixa somente ao finalizar a OS", () => {
    const data = demoDatabase(), order = data.orders[0], product = data.products[0];
    order.details = { ...getOrderDetails(order), items: [{
      id: "stock-line", kind: "produto", referenceId: product.id, name: product.name,
      quantity: 2, price: 1000, discount: 0,
    }] };
    const start = changeOrderStatus(validateDatabase(data), order.id, "Em atendimento");
    const locationId = start.inventory!.defaultLocationId;
    expect(stockLocationBalance(start, product.id, locationId)).toBe(8);
    expect(stockReserved(start, product.id, locationId)).toBe(2);
    expect(stockAvailable(start, product.id, locationId)).toBe(6);
    const finished = changeOrderStatus(start, order.id, "Finalizada");
    expect(stockLocationBalance(finished, product.id, locationId)).toBe(6);
    expect(stockReserved(finished, product.id, locationId)).toBe(0);
    expect(finished.inventory!.reservations[0].events.at(-1)?.status).toBe("Consumida");
  });
  it("libera reserva ao retornar a Aberta e impede alterar peças reservadas", () => {
    const data = demoDatabase(), order = data.orders[0], product = data.products[0];
    order.details = { ...getOrderDetails(order), items: [{
      id: "stock-line", kind: "produto", referenceId: product.id, name: product.name,
      quantity: 2, price: 1000, discount: 0,
    }] };
    const started = changeOrderStatus(validateDatabase(data), order.id, "Em atendimento");
    expect(() => updateOrderDetails(started, order.id,
      (details) => ({ ...details, items: details.items.map((item) => ({ ...item, quantity: 3 })) }),
      "Editar peças")).toThrow("não podem ser alteradas");
    const reopened = changeOrderStatus(started, order.id, "Aberta");
    const locationId = reopened.inventory!.defaultLocationId;
    expect(stockReserved(reopened, product.id, locationId)).toBe(0);
    expect(reopened.inventory!.reservations[0].events.at(-1)?.status).toBe("Liberada");
    expect(stockLocationBalance(reopened, product.id, locationId)).toBe(8);
  });
  it("impede iniciar com quantidade fracionária ou estoque disponível insuficiente", () => {
    const data = demoDatabase(), order = data.orders[0], product = data.products[0];
    order.details = { ...getOrderDetails(order), items: [{
      id: "stock-line", kind: "produto", referenceId: product.id, name: product.name,
      quantity: 1.5, price: 1000, discount: 0,
    }] };
    expect(() => changeOrderStatus(validateDatabase(data), order.id, "Em atendimento")).toThrow("inteiras");
    order.details = { ...getOrderDetails(order), items: [{
      id: "stock-line", kind: "produto", referenceId: product.id, name: product.name,
      quantity: 9, price: 1000, discount: 0,
    }] };
    expect(() => changeOrderStatus(validateDatabase(data), order.id, "Em atendimento")).toThrow("insuficiente");
  });
  it("transfere entre depósitos e mantém padrão sem ajustar fisicamente os produtos", () => {
    const data = demoDatabase(), product = data.products[0], source = data.inventory!.defaultLocationId;
    const withLocation = createStockLocation(data, "Filial");
    const target = withLocation.inventory!.locations.find((item) => item.name === "Filial")!.id;
    const moved = transferStock(withLocation, product.id, source, target, 3, "Abastecimento da filial");
    expect(stockLocationBalance(moved, product.id, source)).toBe(5);
    expect(stockLocationBalance(moved, product.id, target)).toBe(3);
    expect(moved.products.find((item) => item.id === product.id)?.stock).toBe(8);
    expect(setDefaultStockLocation(moved, target).inventory!.defaultLocationId).toBe(target);
    expect(() => transferStock(moved, product.id, source, target, 6, "Excede saldo")).toThrow("Saldo disponível");
  });
});
describe("orcamentos e OS", () => {
  it("calcula total em centavos com desconto", () => {
    const quote = demoDatabase().quotes[0];
    expect(subtotal(quote.items)).toBe(43500);
    expect(total({ ...quote, discount: 3500 })).toBe(40000);
  });
  it("aceita outras despesas com nome e valor manuais no orçamento", () => {
    const data = demoDatabase();
    const quote = data.quotes[0];
    const expense = { id: "expense", kind: "servico" as const, referenceId: otherExpenseServiceId, name: "Hospedagem", quantity: 1, price: 25000 };
    const items = [...quote.items, expense];
    expect(() => validateDatabase({ ...data, quotes: [{ ...quote, items }] })).toThrow();
    const services = withOtherExpenseService(data.services, items);
    expect(services.filter((service) => service.id === otherExpenseServiceId)).toHaveLength(1);
    expect(withOtherExpenseService(services, items)).toBe(services);
    const saved = validateDatabase({ ...data, services, quotes: [{ ...quote, items }] });
    expect(subtotal(saved.quotes[0].items)).toBe(43500 + 25000);
  });
  describe("pedidos de venda", () => {
    function draftInput(data: ReturnType<typeof demoDatabase>) {
      const product = data.products[0];
      return {
        clientId: data.clients[0].id,
        date: "2026-10-10",
        expectedOn: "",
        quoteId: "",
        serviceOrderId: "",
        stockLocationId: data.inventory!.defaultLocationId,
        seller: "Vendedor teste",
        paymentTerms: "30 dias",
        shippingCost: 500,
        otherExpenses: 100,
        discount: 1000,
        notes: "",
        internalNotes: "",
        items: [{
          id: "sale-line-1",
          kind: "produto" as "produto" | "servico",
          referenceId: product.id,
          name: product.name,
          quantity: 2,
          price: 10000,
          discountPercent: 2500,
        }],
      };
    }

    it("mantém compatibilidade com backups sem os campos de pedidos de venda", () => {
      const legacy = JSON.parse(JSON.stringify(demoDatabase())) as {
        salesOrders?: unknown;
        quotes: { salesOrderId?: unknown }[];
      };
      delete legacy.salesOrders;
      legacy.quotes.forEach((quote) => delete quote.salesOrderId);
      const restored = validateDatabase(legacy);
      expect(restored.salesOrders).toEqual([]);
      expect(restored.quotes.every((quote) => quote.salesOrderId === "")).toBe(true);
    });

    it("converte orçamento aprovado em pedido sem substituir a OS nem baixar estoque", () => {
      const data = demoDatabase();
      data.quotes[0].status = "Aprovado";
      const stockBefore = data.products[0].stock;
      const converted = convertQuoteToSalesOrder(data, data.quotes[0].id);
      expect(converted.salesOrders).toHaveLength(1);
      expect(converted.salesOrders[0]).toMatchObject({
        code: "PV-0001",
        quoteId: data.quotes[0].id,
        clientId: data.quotes[0].clientId,
        status: "Em aberto",
      });
      expect(converted.quotes[0].salesOrderId).toBe(converted.salesOrders[0].id);
      expect(converted.orders).toEqual(data.orders);
      expect(converted.products[0].stock).toBe(stockBefore);
      expect(() => convertQuoteToSalesOrder(converted, data.quotes[0].id)).toThrow("já possui");
    });

    it("permite que a mesma proposta aprovada gere uma OS e um pedido de venda", () => {
      const data = demoDatabase();
      data.quotes[0].status = "Aprovado";
      const withServiceOrder = convertQuote(data, data.quotes[0].id);
      const withSalesOrder = convertQuoteToSalesOrder(withServiceOrder, data.quotes[0].id);
      expect(withSalesOrder.quotes[0].orderId).toBe(withServiceOrder.quotes[0].orderId);
      expect(withSalesOrder.quotes[0].salesOrderId).toBe(withSalesOrder.salesOrders[0].id);
      expect(withSalesOrder.products).toEqual(data.products);
      expect(withSalesOrder.finance.entries).toEqual(data.finance.entries);
    });

    it("lança e estorna estoque em ciclos sem depender da situação do pedido", () => {
      const data = demoDatabase();
      const draft = saveSalesOrderDraft(data, draftInput(data));
      const order = draft.salesOrders[0];
      expect(salesOrderTotal(order)).toBe(14600);
      const stockBefore = data.products[0].stock;
      const entriesBefore = data.finance.entries.length;
      const posted = postSalesOrderStock(draft, order.id);
      expect(posted.salesOrders[0].status).toBe("Em aberto");
      expect(posted.salesOrders[0].stockEvents[0]).toMatchObject({ type: "lancamento", reason: expect.stringContaining("Estoque lançado - Depósito:") });
      expect(posted.products[0].stock).toBe(stockBefore - 2);
      expect(posted.movements[0].source).toEqual({ type: "sale", referenceId: order.id, lineId: "sale-line-1" });
      expect(posted.finance.entries).toHaveLength(entriesBefore);
      expect(salesOrderEditable(posted, posted.salesOrders[0])).toBe(false);
      expect(() => postSalesOrderStock(posted, order.id)).toThrow("já foi lançado");
      expect(() => saveSalesOrderDraft(posted, draftInput(posted), order.id)).toThrow("sem estoque lançado");

      const reversed = reverseSalesOrderStock(posted, order.id);
      expect(reversed.products[0].stock).toBe(stockBefore);
      expect(reversed.movements[0].source).toEqual({ type: "saleReversal", referenceId: order.id, lineId: "sale-line-1" });
      expect(salesOrderEditable(reversed, reversed.salesOrders[0])).toBe(true);
      expect(() => reverseSalesOrderStock(reversed, order.id)).toThrow("não possui estoque lançado");

      const again = postSalesOrderStock(reversed, order.id);
      expect(again.salesOrders[0].stockEvents.map((event) => event.type)).toEqual(["lancamento", "estorno", "lancamento"]);
      expect(again.products[0].stock).toBe(stockBefore - 2);
      expect(validateDatabase(JSON.parse(JSON.stringify(again)))).toBeTruthy();

      const tampered = structuredClone(again);
      tampered.movements[0].source!.referenceId = "pedido-inexistente";
      expect(() => validateDatabase(tampered)).toThrow();
    });

    it("altera situações no padrão Bling e mantém cancelado como situação final", () => {
      const data = demoDatabase();
      const draft = saveSalesOrderDraft(data, draftInput(data));
      const id = draft.salesOrders[0].id;
      const progress = changeSalesOrderStatus(draft, id, "Em andamento");
      const done = changeSalesOrderStatus(progress, id, "Atendido");
      expect(done.salesOrders[0].events.map((event) => event.status)).toEqual(["Em aberto", "Em andamento", "Atendido"]);
      expect(salesOrderEditable(done, done.salesOrders[0])).toBe(false);
      expect(() => changeSalesOrderStatus(done, id, "Atendido")).toThrow("já está atendido");
      const reopened = changeSalesOrderStatus(done, id, "Em aberto");
      expect(salesOrderEditable(reopened, reopened.salesOrders[0])).toBe(true);
      const cancelled = cancelSalesOrder(reopened, id, "Cliente desistiu");
      expect(() => changeSalesOrderStatus(cancelled, id, "Em aberto")).toThrow("cancelados não podem");
      expect(() => postSalesOrderStock(cancelled, id)).toThrow("cancelados não movimentam");
    });

    it("rejeita estoque insuficiente e cancela venda com estoque lançado estornando os produtos", () => {
      const data = demoDatabase();
      const input = draftInput(data);
      input.items[0].quantity = data.products[0].stock + 1;
      const tooLarge = saveSalesOrderDraft(data, input);
      expect(() => postSalesOrderStock(tooLarge, tooLarge.salesOrders[0].id)).toThrow("Estoque disponível insuficiente");
      expect(data.products[0].stock).toBe(8);

      input.items[0].quantity = 2;
      const draft = saveSalesOrderDraft(data, input);
      const posted = postSalesOrderStock(draft, draft.salesOrders[0].id);
      const cancelled = cancelSalesOrder(posted, posted.salesOrders[0].id, "Venda desistida");
      expect(cancelled.salesOrders[0].status).toBe("Cancelado");
      expect(cancelled.salesOrders[0].stockEvents.at(-1)).toMatchObject({ type: "estorno", reason: "Venda desistida" });
      expect(cancelled.products[0].stock).toBe(data.products[0].stock);
      expect(cancelled.movements[0].source).toEqual({
        type: "saleReversal", referenceId: draft.salesOrders[0].id, lineId: "sale-line-1",
      });
      expect(cancelled.finance.entries).toEqual(data.finance.entries);
      expect(() => cancelSalesOrder(cancelled, cancelled.salesOrders[0].id, "Duplicado")).toThrow("já está cancelado");
    });

    it("migra pedidos confirmados de versões anteriores para estoque lançado", () => {
      const data = demoDatabase();
      const draft = saveSalesOrderDraft(data, draftInput(data));
      const posted = postSalesOrderStock(draft, draft.salesOrders[0].id);
      const cancelled = cancelSalesOrder(posted, posted.salesOrders[0].id, "Venda desistida");
      const legacy = JSON.parse(JSON.stringify(cancelled));
      const [launch, reversal] = cancelled.salesOrders[0].stockEvents;
      legacy.salesOrders[0].events = [
        { status: "Rascunho", at: cancelled.salesOrders[0].createdAt, reason: "Pedido de venda criado" },
        { status: "Confirmado", at: launch.at, reason: "Pedido confirmado" },
        { status: "Cancelado", at: reversal.at, reason: "Venda desistida" },
      ];
      delete legacy.salesOrders[0].stockEvents;
      const restored = validateDatabase(legacy).salesOrders[0];
      expect(restored.events.map((event) => event.status)).toEqual(["Em aberto", "Atendido", "Cancelado"]);
      expect(restored.stockEvents.map((event) => event.type)).toEqual(["lancamento", "estorno"]);
    });

    it("lança contas por grupo, bloqueia cancelamento e permite estornar as contas", () => {
      const bank = { id: "bank", name: "Conta principal", bank: "Banco", agency: "1", account: "1", kind: "Corrente" as const, active: true };
      const data = saveBankAccount(demoDatabase(), bank);
      const input = draftInput(data);
      input.items.push({ id: "sale-line-2", kind: "servico" as const, referenceId: data.services[0].id,
        name: data.services[0].name, quantity: 1, price: 5000, discountPercent: 0 });
      const draft = saveSalesOrderDraft(data, input);
      const id = draft.salesOrders[0].id;
      const preview = previewSalesOrderBilling(draft, id);
      expect(preview.map((group) => group.kind)).toEqual(["Produtos", "Serviços"]);
      expect(preview.reduce((sum, group) => sum + group.amount, 0)).toBe(salesOrderTotal(draft.salesOrders[0]));
      expect(preview[1].orders[0].items?.map((item) => item.name)).toEqual([data.services[0].name, "Frete", "Outras despesas"]);
      const terms = { accountId: bank.id, dueOn: "2026-11-20", paymentMethod: "Pix" as const };
      const billed = billSalesOrder(draft, id, { Produtos: terms, Serviços: terms }, preview);
      const entries = billed.finance.entries.filter((entry) => entry.description.endsWith("Pedido: PV-0001"));
      expect(entries).toHaveLength(2);
      const invoices = salesOrderInvoices(billed, id);
      expect(invoices.map((invoice) => invoice.kind)).toEqual(["Produtos", "Serviços"]);
      for (const invoice of invoices) {
        const entry = entries.find((item) => item.invoiceId === invoice.id);
        expect(entry).toMatchObject({ kind: "Receber", amount: invoice.amount, paymentMethod: "Pix", accountId: bank.id });
        expect(invoice.orders[0]).toMatchObject({ orderId: id, code: "PV-0001" });
      }
      expect(previewSalesOrderBilling(billed, id)).toEqual([]);
      expect(salesOrderEditable(billed, billed.salesOrders[0])).toBe(false);
      expect(() => cancelSalesOrder(billed, id, "Cliente desistiu")).toThrow("Estorne as contas");

      const reversed = reverseSalesOrderBilling(billed, id);
      expect(salesOrderInvoices(reversed, id)).toHaveLength(0);
      expect(reversed.finance.invoices.filter((invoice) => invoices.some((item) => item.id === invoice.id)).every((invoice) => invoice.canceled)).toBe(true);
      expect(salesOrderEditable(reversed, reversed.salesOrders[0])).toBe(true);
      expect(cancelSalesOrder(reversed, id, "Cliente desistiu").salesOrders[0].status).toBe("Cancelado");
    });

    it("gera ordem de serviço vinculada uma única vez", () => {
      const data = demoDatabase();
      const draft = saveSalesOrderDraft(data, draftInput(data));
      const id = draft.salesOrders[0].id;
      const result = createServiceOrderFromSalesOrder(draft, id);
      const serviceOrder = result.orders.at(-1)!;
      expect(result.salesOrders[0].serviceOrderId).toBe(serviceOrder.id);
      expect(serviceOrder).toMatchObject({ clientId: draft.salesOrders[0].clientId, status: "Aberta" });
      expect(serviceOrder.notes).toContain("Total do pedido");
      expect(() => createServiceOrderFromSalesOrder(result, id)).toThrow("já está vinculado");
    });
  });
  it("bloqueia desconto superior ao subtotal", () => {
    const data = demoDatabase();
    data.quotes[0].discount = 50000;
    expect(() => validateDatabase(data)).toThrow();
  });
  it("exige aprovacao para gerar OS e impede duplicacao", () => {
    const data = demoDatabase();
    expect(() => convertQuote(data, data.quotes[0].id)).toThrow("Aprove");
    data.quotes[0].status = "Aprovado";
    const result = convertQuote(data, data.quotes[0].id);
    expect(result.orders).toHaveLength(5);
    expect(result.orders[4].code).toBe("OS-0005");
    expect(() => convertQuote(result, data.quotes[0].id)).toThrow("ja possui");
    expect(result.products[0].stock).toBe(data.products[0].stock);
  });
  it("leva os valores do orçamento para a OS faturar ao finalizar, sem duplicar com pedido de venda", () => {
    const data = demoDatabase();
    data.quotes[0] = { ...data.quotes[0], status: "Aprovado", discount: 500 };
    const converted = convertQuote(data, data.quotes[0].id);
    const order = converted.orders.at(-1)!;
    expect(getOrderDetails(order).items.map((item) => item.id)).toEqual(["demo-line-1", "demo-line-2"]);
    expect(orderValues(getOrderDetails(order)).total).toBe(total(data.quotes[0]));
    const finalized = { ...converted, orders: converted.orders.map((item) => item.id === order.id ? { ...item, status: "Finalizada" as const } : item) };
    expect(pendingBillingOrders(finalized).map((item) => item.id)).toContain(order.id);
    const withSalesOrder = convertQuoteToSalesOrder(converted, data.quotes[0].id);
    expect(getOrderDetails(withSalesOrder.orders.at(-1)!)).toMatchObject({ items: [], discount: 0 });
  });
  it("fatura OS antigas sem itens pelo orçamento aprovado vinculado e copia valores ao vincular", () => {
    const data = demoDatabase();
    data.quotes[0] = { ...data.quotes[0], status: "Aprovado", items: data.quotes[0].items.filter((item) => item.kind === "servico") };
    const converted = convertQuote(data, data.quotes[0].id);
    const id = converted.orders.at(-1)!.id;
    const legacy = { ...converted, orders: converted.orders.map((item) => item.id === id
      ? { ...item, status: "Finalizada" as const, details: { ...getOrderDetails(item), items: [] } } : item) };
    expect(pendingBillingOrders(legacy).map((item) => item.id)).toContain(id);
    expect(previewBilling(legacy, [id])[0]).toMatchObject({ kind: "Serviços", amount: total(data.quotes[0]) });
    expect(nfseDraftFromServiceOrder(legacy, id).service.amount).toBe(total(data.quotes[0]));
    const unlinked = { ...legacy, quotes: legacy.quotes.map((item) => ({ ...item, orderId: "" })) };
    expect(pendingBillingOrders(unlinked).map((item) => item.id)).not.toContain(id);
    const relinked = associateQuote(unlinked, id, data.quotes[0].id);
    expect(getOrderDetails(relinked.orders.find((item) => item.id === id)!).items).toHaveLength(1);
    expect(quoteItemsMissingOnOrder(relinked, id, data.quotes[0].id)).toBe(false);
    expect(() => copyQuoteItemsToOrder(relinked, id, data.quotes[0].id)).toThrow("Só é possível");
  });
  it("registra autor, data e snapshot imutavel ao aprovar orcamento", () => {
    const data = demoDatabase();
    const at = "2026-10-22T14:30:00.000Z";
    const approved = changeQuoteStatus(data, data.quotes[0].id, "Aprovado", {
      userId: "user-admin",
      name: "Administração",
    }, at);
    expect(approved.quotes[0].approval).toMatchObject({
      at,
      approverUserId: "user-admin",
      approverName: "Administração",
      snapshot: {
        clientId: data.quotes[0].clientId,
        date: data.quotes[0].date,
        expires: data.quotes[0].expires,
        items: data.quotes[0].items,
        discount: data.quotes[0].discount,
        notes: data.quotes[0].notes,
        equipmentModels: data.quotes[0].equipmentModels,
      },
    });
    const changedTerms = structuredClone(approved);
    changedTerms.quotes[0].discount += 1;
    expect(() => validateDatabase(changedTerms)).toThrow();
    expect(() =>
      changeQuoteStatus(approved, approved.quotes[0].id, "Recusado", {
        userId: "user-admin",
        name: "Administração",
      }),
    ).toThrow("não pode ter a situação alterada");
  });
  it("nao aprova orcamento vencido", () => {
    const data = demoDatabase();
    data.quotes[0].expires = shiftDay(data.quotes[0].expires, -16);
    expect(() =>
      changeQuoteStatus(data, data.quotes[0].id, "Aprovado", {
        userId: "user-admin",
        name: "Administração",
      }),
    ).toThrow("Orçamento vencido");
  });
  it("registra mudanca de status no historico", () => {
    const data = demoDatabase();
    const result = changeOrderStatus(data, data.orders[0].id, "Finalizada");
    expect(result.orders[0].status).toBe("Finalizada");
    expect(result.orders[0].history[0].description).toContain("Finalizada");
  });
  it("estorna parcialmente consumo de OS finalizada com auditoria, limite e margem líquida", () => {
    const data = demoDatabase(), order = data.orders[0], product = data.products[0];
    order.details = { ...getOrderDetails(order), items: [{
      id: "consumed-line", kind: "produto", referenceId: product.id, name: product.name,
      quantity: 2, price: 15000, discount: 0,
    }] };
    const finalized = changeOrderStatus(validateDatabase(data), order.id, "Finalizada");
    const available = reversibleConsumptionItems(finalized, order.id);
    expect(available).toHaveLength(1);
    expect(available[0]).toMatchObject({ productId: product.id, consumedQuantity: 2, remainingQuantity: 2 });
    expect(() => reverseOrderConsumption(finalized, order.id, { [available[0].id]: 1 }, "Devolução", false))
      .toThrow("Confirme");
    const partial = reverseOrderConsumption(finalized, order.id, { [available[0].id]: 1 },
      "Peça não utilizada na OS.", true);
    expect(partial.orders.find((item) => item.id === order.id)?.status).toBe("Finalizada");
    expect(partial.products.find((item) => item.id === product.id)?.stock).toBe(product.stock - 1);
    expect(partial.inventory!.consumptionReversals).toHaveLength(1);
    expect(partial.movements[0]).toMatchObject({
      delta: 1, reason: "Estorno de consumo da OS OS-0001: Peça não utilizada na OS.",
      source: { type: "consumptionReversal", referenceId: partial.inventory!.consumptionReversals[0].id },
      unitCost: product.cost, averageCostBefore: product.cost, averageCostAfter: product.cost,
    });
    expect(orderMargin(partial, partial.orders.find((item) => item.id === order.id)!)).toMatchObject({
      cost: product.cost, margin: 30000 - product.cost,
    });
    expect(reversibleConsumptionItems(partial, order.id)[0].remainingQuantity).toBe(1);
    expect(() => reverseOrderConsumption(partial, order.id,
      { [available[0].id]: 2 }, "Quantidade excedente.", true)).toThrow("superior");
    const complete = reverseOrderConsumption(partial, order.id,
      { [available[0].id]: 1 }, "Segunda peça não utilizada.", true);
    expect(reversibleConsumptionItems(complete, order.id)).toEqual([]);
    expect(complete.products.find((item) => item.id === product.id)?.stock).toBe(product.stock);
    expect(orderMargin(complete, complete.orders.find((item) => item.id === order.id)!))
      .toMatchObject({ cost: 0, margin: 30000 });
    expect(validateDatabase(JSON.parse(JSON.stringify(complete)))).toEqual(complete);
    const altered = structuredClone(complete);
    altered.inventory!.consumptionReversals[0].items[0].quantity = 2;
    expect(() => validateDatabase(altered)).toThrow("Reposição de peça");
    expect(() => reverseOrderConsumption(finalized, "unknown", { [available[0].id]: 1 }, "Motivo válido", true))
      .toThrow("OS finalizada");
  });
});

describe("reagendamento pelo calend?rio", () => {
  it("altera data e hor?rio e registra no hist?rico", () => {
    const data = demoDatabase();
    const order = data.orders.find((item) => item.status !== "Finalizada")!;
    const next = rescheduleOrder(data, order.id, "2027-03-15", "14:30");
    const moved = next.orders.find((item) => item.id === order.id)!;
    expect([moved.date, moved.time]).toEqual(["2027-03-15", "14:30"]);
    expect(moved.history.at(-1)!.description).toContain("para 15/03/2027 14:30");
  });
  it("bloqueia OS finalizada", () => {
    const data = demoDatabase();
    const order = data.orders[0];
    const done = { ...data, orders: data.orders.map((item) => item.id === order.id ? { ...item, status: "Finalizada" as const } : item) };
    expect(() => rescheduleOrder(done, order.id, "2027-03-15", "09:00")).toThrow("finalizada");
  });
});
