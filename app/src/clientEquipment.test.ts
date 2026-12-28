import { afterEach, describe, expect, it, vi } from "vitest";
import { demoDatabase, getOrderDetails, validateDatabase } from "./domain";
import { clientEquipmentHistory, formatEquipmentNumber, linkClientEquipment, saveEquipmentBrand, saveEquipmentModel, selectEquipmentModel, unlinkClientEquipment } from "./equipmentCatalogData";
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
  it("permite vários modelos na mesma operação e novos vínculos posteriores do mesmo modelo", () => {
    let data = fixture();
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], id: "bike", name: "Bicicleta" });
    const linked = linkClientEquipment(data, data.clients[0].id, [{ modelId: "e8", quantity: 2 }, { modelId: "bike", quantity: 3 }]);
    const more = linkClientEquipment(linked, data.clients[0].id, [{ modelId: "e8", quantity: 1 }]);
    expect(more.equipment.filter((item) => item.model?.modelId === "e8")).toHaveLength(3);
    expect(more.equipment.filter((item) => item.model?.modelId === "bike")).toHaveLength(3);
  });
  it("numera em sequência permanente e nunca reaproveita o número após desvincular", () => {
    const data = fixture();
    const clientId = data.clients[0].id;
    const start = data.settings.equipmentSequence;
    expect(data.equipment.every((item) => item.number && item.number <= start)).toBe(true);
    const linked = linkClientEquipment(data, clientId, [{ modelId: "e8", quantity: 2 }]);
    const created = linked.equipment.slice(-2);
    expect(created.map((item) => item.number)).toEqual([start + 1, start + 2]);
    expect(created.map((item) => item.assetCode)).toEqual([formatEquipmentNumber(start + 1), formatEquipmentNumber(start + 2)]);
    const unlinked = unlinkClientEquipment(linked, clientId, created[1].id);
    const relinked = linkClientEquipment(unlinked, clientId, [{ modelId: "e8", quantity: 1 }]);
    expect(relinked.equipment.at(-1)?.number).toBe(start + 3);
    expect(relinked.equipment.find((item) => item.id === created[1].id)).toMatchObject({ number: start + 2, unlinked: true });
    const removed = validateDatabase({ ...relinked, equipment: relinked.equipment.filter((item) => item.id !== relinked.equipment.at(-1)?.id) });
    expect(linkClientEquipment(removed, clientId, [{ modelId: "e8", quantity: 1 }]).equipment.at(-1)?.number).toBe(start + 4);
    expect(() => validateDatabase({ ...relinked, equipment: relinked.equipment.map((item) => item.id === created[0].id ? { ...item, number: start + 2 } : item) }))
      .toThrow("Numeração de equipamento duplicada");
  });
  it("numera equipamentos antigos ao carregar e converte apenas códigos automáticos", () => {
    const data = fixture();
    const uuid = "EQ-00000000-0000-4000-8000-000000000001";
    const raw = JSON.parse(JSON.stringify(data));
    raw.settings.equipmentSequence = 0;
    raw.equipment.forEach((item: Record<string, unknown>) => delete item.number);
    raw.equipment[0].assetCode = uuid; raw.equipment[0].serial = uuid;
    raw.equipment[1].assetCode = "PATRIMONIO-7"; raw.equipment[1].serial = "SN-7";
    delete raw.equipment[2].assetCode;
    const loaded = validateDatabase(raw);
    expect(loaded.equipment.map((item) => item.number)).toEqual([1, 2, 3]);
    expect(loaded.equipment[0]).toMatchObject({ assetCode: "EQ-00001", serial: "EQ-00001" });
    expect(loaded.equipment[1]).toMatchObject({ assetCode: "PATRIMONIO-7", serial: "SN-7" });
    expect(loaded.equipment[2].assetCode).toBe("EQ-00003");
    expect(loaded.settings.equipmentSequence).toBe(3);
    expect(validateDatabase(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);
  });
  it("a etiqueta mostra a numeração permanente mesmo quando há código manual", async () => {
    const unit = { ...fixture().equipment[0], number: 7, assetCode: "PATRIMONIO-7", serial: "SN-7" };
    const html = await equipmentLabelsHtml([unit], { origin: "https://example.test", companyId: "10000000-0000-4000-8000-000000000001",
      company: "Alpha Tec", client: "Academia", phone: "11987654321" });
    expect(html).toContain('<span class="number">EQ-00007</span>');
    expect(html).toContain('<small class="extra">PATRIMONIO-7</small>');
    expect(html).toContain("Um equipamento cuidado por");
    expect(html).toContain("(11) 98765-4321");
  });
  it("impede códigos repetidos entre clientes inclusive ao importar dados", () => {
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
