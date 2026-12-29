import { afterEach, describe, expect, it, vi } from "vitest";
import { demoDatabase, getOrderDetails, validateDatabase } from "./domain";
import { clientEquipmentHistory, formatEquipmentNumber, linkClientEquipment, matchProposalModels, proposalLinks, saveEquipmentBrand, saveEquipmentModel, selectEquipmentModel, unlinkClientEquipment } from "./equipmentCatalogData";
import { equipmentLabelsHtml } from "./equipmentLabels";
import { clientMaintenanceEquipment } from "./maintenanceContracts";
import { orderEquipmentQuestionnaires } from "./questionnaires";

function fixture() {
  let data = saveEquipmentBrand(demoDatabase(), { id: "konnen", name: "Konnen", archived: false });
  data = saveEquipmentModel(data, { id: "e8", brandId: "konnen", line: "Cardio", name: "Esteira E8", category: "Esteiras", notes: "", archived: false });
  return data;
}

afterEach(() => vi.restoreAllMocks());

describe("linhas e equipamentos dos clientes", () => {
  it("persiste a linha separada da categoria e permite o mesmo nome em linhas diferentes", () => {
    const data = fixture();
    const second = saveEquipmentModel(data, { ...data.equipmentModels[0], id: "e8-other", line: "Profissional" });
    expect(selectEquipmentModel(second, "e8")).toMatchObject({ line: "Cardio", category: "Esteiras" });
    expect(() => saveEquipmentModel(second, { ...second.equipmentModels[0], id: "duplicate", line: " CARDIO " })).toThrow("marca e linha");
    expect(validateDatabase(JSON.parse(JSON.stringify(second))).equipmentModels[0].line).toBe("Cardio");
  });
  it("transforma quantidade 2 em duas unidades e reutiliza o catálogo em outro cliente", () => {
    const data = fixture();
    const clientA = data.clients[0].id;
    const clientB = data.clients[1].id;
    const linked = linkClientEquipment(data, clientA, [{ modelId: "e8", quantity: 2 }]);
    const both = linkClientEquipment(linked, clientB, [{ modelId: "e8", quantity: 2 }]);
    const units = both.equipment.filter((item) => item.model?.modelId === "e8");
    expect(units).toHaveLength(4);
    expect(units.filter((item) => item.clientId === clientA)).toHaveLength(2);
    expect(units.filter((item) => item.clientId === clientB)).toHaveLength(2);
    expect(new Set(units.map((item) => item.id)).size).toBe(4);
    expect(new Set(units.map((item) => item.assetCode)).size).toBe(4);
    expect(units.every((item) => /^EQ-\d{5}$/.test(item.assetCode ?? "") && item.serial === item.assetCode)).toBe(true);
    expect(units.every((item) => item.model?.line === "Cardio")).toBe(true);
    expect(both.equipmentModels).toEqual(data.equipmentModels);
    expect(both.equipmentBrands).toEqual(data.equipmentBrands);
    expect(data.equipment).toHaveLength(3);
    expect(validateDatabase(JSON.parse(JSON.stringify(both))).equipment).toEqual(both.equipment);
  });
  it("associa as linhas do arquivo ao catálogo pelo código (ou pela descrição) e soma as quantidades sem valores", () => {
    let data = fixture();
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], code: "zx-900" });
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], id: "bike", name: "Bicicleta Vertical", code: "BK-1" });
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], id: "bike-old", name: "Bicicleta antiga", code: "BK-OLD", line: "Antiga", archived: true });
    expect(matchProposalModels(data, { code: "bk-old", description: "Bicicleta antiga" })).toEqual([]);
    expect(matchProposalModels(data, { code: " ZX-900 ", description: "outro texto" }).map((model) => model.id)).toEqual(["e8"]);
    expect(matchProposalModels(data, { code: "BK-1", description: "" }).map((model) => model.id)).toEqual(["bike"]);
    expect(matchProposalModels(data, { code: "SEM-CODIGO", description: "bicicleta  VERTICAL" }).map((model) => model.id)).toEqual(["bike"]);
    expect(matchProposalModels(data, { code: "SEM-CODIGO", description: "Remo" })).toEqual([]);
    const links = proposalLinks([
      { code: "ZX-900", modelId: "e8", quantity: "2" }, { code: "BK-1", modelId: "bike", quantity: "1" }, { code: "ZX-900", modelId: "e8", quantity: "3" },
    ]);
    expect(links).toEqual([{ modelId: "e8", quantity: 5 }, { modelId: "bike", quantity: 1 }]);
    const linked = linkClientEquipment(data, data.clients[0].id, links);
    expect(linked.equipment.filter((item) => item.clientId === data.clients[0].id && item.model?.modelId === "e8")).toHaveLength(5);
    expect(() => proposalLinks([{ code: "X1", modelId: "", quantity: "1" }])).toThrow("Escolha o equipamento do catálogo para X1");
    expect(() => proposalLinks([{ code: "X1", modelId: "e8", quantity: "1,5" }])).toThrow("quantidade inteira");
  });
  it("permite vários modelos na mesma operação e novos vínculos posteriores do mesmo modelo", () => {
    let data = fixture();
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], id: "bike", name: "Bicicleta" });
    const linked = linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 2 }, { modelId: "bike", quantity: 3 }]);
    const more = linkClientEquipment(linked, data.clients[0].id, [{ modelId: "e8", quantity: 1 }]);
    expect(more.equipment.filter((item) => item.model?.modelId === "e8")).toHaveLength(3);
    expect(more.equipment.filter((item) => item.model?.modelId === "bike")).toHaveLength(3);
  });
  it("numera por academia a partir de 1 e reaproveita na academia o número vago após desvincular", () => {
    const data = fixture();
    const [clientA, clientB] = [data.clients[0].id, data.clients[1].id];
    const startA = data.equipment.filter((item) => item.clientId === clientA).length;
    const startB = data.equipment.filter((item) => item.clientId === clientB).length;
    const startCode = data.settings.equipmentSequence;
    const linked = linkClientEquipment(linkClientEquipment(data, clientA, [{ modelId: "e8", quantity: 2 }]), clientB, [{ modelId: "e8", quantity: 2 }]);
    const [a1, a2, b1, b2] = linked.equipment.slice(-4);
    expect([a1, a2].map((item) => item.number)).toEqual([startA + 1, startA + 2]);
    expect([b1, b2].map((item) => item.number)).toEqual([startB + 1, startB + 2]);
    expect([a1, a2, b1, b2].map((item) => item.assetCode)).toEqual([1, 2, 3, 4].map((n) => formatEquipmentNumber(startCode + n)));
    const unlinked = unlinkClientEquipment(linked, clientA, a1.id);
    const relinked = linkClientEquipment(unlinked, clientA, [{ modelId: "e8", quantity: 2 }]);
    // O RG continua novo e único; o número da etiqueta ocupa a vaga e depois segue a sequência.
    expect(relinked.equipment.slice(-2)).toMatchObject([
      { number: startA + 1, assetCode: formatEquipmentNumber(startCode + 5) },
      { number: startA + 3, assetCode: formatEquipmentNumber(startCode + 6) },
    ]);
    expect(relinked.equipment.find((item) => item.id === a1.id)).toMatchObject({ number: startA + 1, unlinked: true });
    expect(() => validateDatabase({ ...relinked, equipment: relinked.equipment.map((item) => item.id === a2.id ? { ...item, number: startA + 1 } : item) }))
      .toThrow("Numeração de equipamento duplicada na academia");
  });
  it("começa em 01 para a academia mesmo com sequência antiga maior", () => {
    const data = fixture();
    const clientId = "academia-nova";
    const cleared = validateDatabase({ ...data, clients: [...data.clients, { ...data.clients[1], id: clientId, document: "" }],
      settings: { ...data.settings, equipmentSequences: { ...data.settings.equipmentSequences, [clientId]: 4 } } });
    expect(linkClientEquipment(cleared, clientId, [{ modelId: "e8", quantity: 2 }]).equipment.slice(-2).map((item) => item.number)).toEqual([1, 2]);
  });
  it("renumera por academia os dados da numeração global e converte apenas códigos automáticos", () => {
    const data = fixture();
    const uuid = "EQ-00000000-0000-4000-8000-000000000001";
    const raw = JSON.parse(JSON.stringify(data));
    raw.settings.equipmentSequence = 0;
    delete raw.settings.equipmentSequences;
    raw.equipment.forEach((item: Record<string, unknown>) => delete item.number);
    raw.equipment[0].assetCode = uuid; raw.equipment[0].serial = uuid;
    raw.equipment[1].assetCode = "PATRIMONIO-7"; raw.equipment[1].serial = "SN-7";
    delete raw.equipment[2].assetCode;
    const loaded = validateDatabase(raw);
    const expected = new Map<string, number>();
    expect(loaded.equipment.map((item) => item.number)).toEqual(loaded.equipment.map((item) => {
      expected.set(item.clientId, (expected.get(item.clientId) ?? 0) + 1);
      return expected.get(item.clientId);
    }));
    expect(loaded.equipment[0]).toMatchObject({ assetCode: "EQ-00001", serial: "EQ-00001" });
    expect(loaded.equipment[1]).toMatchObject({ assetCode: "PATRIMONIO-7", serial: "SN-7" });
    expect(loaded.equipment[2].assetCode).toBe("EQ-00002");
    expect(loaded.settings.equipmentSequence).toBe(2);
    expect(loaded.settings.equipmentSequences).toEqual(Object.fromEntries(expected));
    expect(validateDatabase(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);

    const global = JSON.parse(JSON.stringify(loaded));
    delete global.settings.equipmentSequences;
    global.equipment.forEach((item: { number: number }, index: number) => { item.number = 10 + index; });
    expect(validateDatabase(global).equipment.map((item) => item.number)).toEqual(loaded.equipment.map((item) => item.number));

    // Unidades desvinculadas com números globais menores não empurram as vinculadas: estas começam em 01.
    const clientId = loaded.equipment[0].clientId;
    const withUnlinked = JSON.parse(JSON.stringify(global));
    withUnlinked.equipment.forEach((item: { clientId: string; number: number; unlinked?: true }, index: number) => {
      if (item.clientId === clientId && index === 0) item.unlinked = true;
    });
    const converted = validateDatabase(withUnlinked).equipment.filter((item) => item.clientId === clientId);
    const linkedCount = converted.filter((item) => !item.unlinked).length;
    expect(converted.filter((item) => !item.unlinked).map((item) => item.number)).toEqual(Array.from({ length: linkedCount }, (_, index) => index + 1));
    expect(converted.find((item) => item.unlinked)?.number).toBe(linkedCount + 1);
  });
  it("a etiqueta mostra o número da academia e o código permanente em letra menor", async () => {
    const unit = { ...fixture().equipment[0], number: 7, assetCode: "PATRIMONIO-7", serial: "SN-7" };
    const html = await equipmentLabelsHtml([unit], { origin: "https://example.test", companyId: "10000000-0000-4000-8000-000000000001",
      company: "Alpha Tec", client: "Academia", phone: "11987654321" });
    expect(html).toContain('<span class="number">Nº 07</span>');
    expect(html).toContain('<small class="extra">PATRIMONIO-7</small>');
    expect(html).toContain("Um equipamento cuidado por");
    expect(html).toContain("(11) 98765-4321");
  });  it("impede códigos repetidos entre clientes inclusive ao importar dados", () => {
    const data = fixture();
    data.equipment[0].assetCode = "EQ-UNICO";
    data.equipment[1].assetCode = "eq-unico";
    expect(() => validateDatabase(data)).toThrow("duplicado entre os clientes");
  });
  it.each([0, -1, 1.5, 10001, NaN])("rejeita quantidade inválida %s sem criar unidades", (quantity) => {
    const data = fixture();
    expect(() => linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity }])).toThrow();
    expect(data.equipment).toHaveLength(3);
  });
  it("valida cliente, catálogo ativo e seleção antes de salvar o lote", () => {
    const data = fixture();
    expect(() => linkClientEquipment(data, "missing", [{ modelId: "e8", quantity: 1 }])).toThrow("cliente ativo");
    expect(() => linkClientEquipment(data, data.clients[0].id, [])).toThrow();
    expect(() => linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 1 }, { modelId: "e8", quantity: 2 }])).toThrow("duplicado");
    expect(() => linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 1 }, { modelId: "missing", quantity: 2 }])).toThrow("indisponível");
    data.equipmentModels[0].archived = true;
    expect(() => linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 1 }])).toThrow("indisponível");
    data.equipmentModels[0].archived = false;
    data.equipmentBrands[0].archived = true;
    expect(() => linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 1 }])).toThrow("indisponível");
    data.clients[0].active = false;
    expect(() => linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 1 }])).toThrow("cliente ativo");
  });
  it("mantém modelos legados sem linha e unidades antigas sem código compatíveis", () => {
    const data = fixture();
    delete data.equipmentModels[0].line;
    const linked = linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 1 }]);
    expect(linked.equipment.at(-1)!.model?.line).toBe("");
    expect(linked.equipment[0].assetCode).toMatch(/^EQ-\d{5}$/);
  });
});

describe("histórico por unidade do cliente", () => {
  it("desvincula a unidade sem apagar a OS e impede seu uso em uma nova OS", () => {
    const data = fixture();
    const order = data.orders[0];
    const { clientId, equipmentId } = order;
    expect(() => unlinkClientEquipment(data, data.clients[1].id, equipmentId)).toThrow("não está vinculado");
    const updated = unlinkClientEquipment(data, clientId, equipmentId);
    expect(clientEquipmentHistory(updated, clientId, equipmentId)).toContainEqual(order);
    expect(clientMaintenanceEquipment(updated, clientId).map((item) => item.id)).not.toContain(equipmentId);
    const selection = [{ equipmentId, questionnaireId: "" }];
    expect(() => orderEquipmentQuestionnaires(updated, clientId, selection, [])).toThrow("desvinculado");
    expect(orderEquipmentQuestionnaires(updated, clientId, selection, [], [equipmentId]).equipmentId).toBe(equipmentId);
  });

  it("desvincula várias unidades de uma vez e recusa o lote inteiro se uma for inválida", () => {
    const base = fixture(), clientId = base.clients[0].id;
    const data = linkClientEquipment(base, clientId, [{ modelId: "e8", quantity: 3 }]);
    const ids = data.equipment.slice(-3).map((unit) => unit.id);
    expect(() => unlinkClientEquipment(data, clientId, [ids[0], "missing"])).toThrow("não está vinculado");
    const updated = unlinkClientEquipment(data, clientId, ids.slice(0, 2));
    expect(updated.equipment.filter((unit) => ids.includes(unit.id)).map((unit) => Boolean(unit.unlinked))).toEqual([true, true, false]);
  });

  it("mostra tarefas principais e associadas, incluindo arquivadas, sem misturar unidades do mesmo modelo", () => {
    const base = fixture();
    const data = linkClientEquipment(base, base.clients[0].id, [{ modelId: "e8", quantity: 2 }]);
    const [first, second] = data.equipment.slice(-2);
    const order = data.orders[0];
    data.orders = [
      { ...order, id: "first", code: "OS-1001", equipmentId: first.id, date: "2026-10-01", status: "Finalizada", details: { ...getOrderDetails(order), report: "Troca da correia", archived: true } },
      { ...order, id: "associated", code: "OS-1002", equipmentId: second.id, date: "2026-10-05", details: { ...getOrderDetails(order), equipmentIds: [first.id], report: "Lubrificação" } },
      { ...order, id: "second-only", code: "OS-1003", equipmentId: second.id, date: "2026-10-06" },
      { ...order, id: "generic", code: "OS-1004", equipmentId: "", details: { ...getOrderDetails(order), equipmentModels: [selectEquipmentModel(data, "e8")] } },
    ];
    expect(clientEquipmentHistory(data, first.clientId, first.id).map((item) => item.id)).toEqual(["associated", "first"]);
    expect(getOrderDetails(clientEquipmentHistory(data, first.clientId, first.id)[1]).report).toBe("Troca da correia");
    expect(clientEquipmentHistory(data, second.clientId, second.id).map((item) => item.id)).toEqual(["second-only", "associated"]);
    expect(() => clientEquipmentHistory(data, data.clients[1].id, first.id)).toThrow("não vinculado");
  });
});
