import { describe, expect, it } from "vitest";
import { convertQuote, demoDatabase, getOrderDetails, replicateOrder, validateDatabase } from "./domain";
import { bulkUpdateCatalogEquipment, catalogRows, saveEquipmentBrand, saveEquipmentModel, selectEquipmentModel } from "./equipmentCatalogData";
import { mobileSnapshotSchema } from "./mobile";
import { archiveQuestionnaire, equipmentDefaultQuestionnaire, orderEquipmentQuestionnaires, saveQuestionnaire } from "./questionnaires";
import { questionnaireDisplaySchema } from "./questionnaireSchema";

function fixture() {
  let data = saveEquipmentBrand(demoDatabase(), { id: "brand", name: "Marca teste", archived: false });
  data = saveEquipmentModel(data, { id: "model", brandId: "brand", name: "Esteira X", category: "Cardio", notes: "Modelo de catálogo", archived: false });
  return data;
}

describe("catálogo de marcas e modelos", () => {
  it("filtra o cadastro por marca e categoria junto com a busca", () => {
    let data = saveEquipmentBrand(fixture(), { id: "brand-2", name: "Outra", archived: false });
    data = saveEquipmentModel(data, { id: "model-2", brandId: "brand-2", name: "Leg press", category: "Musculação", notes: "", archived: false });
    data = saveEquipmentModel(data, { id: "model-3", brandId: "brand", name: "Item XYZ", category: "", notes: "", archived: false });
    const ids = (filters: { brandId?: string; category?: string }, query = "") => catalogRows(data, query, false, filters).map((row) => row.model.id);
    expect(ids({ brandId: "brand" })).toEqual(["model", "model-3"]);
    expect(ids({ category: "Musculação" })).toEqual(["model-2"]);
    expect(ids({ category: "" })).toEqual(["model-3"]);
    expect(ids({ brandId: "brand", category: "*" }, "esteira")).toEqual(["model"]);
    expect(ids({ brandId: "brand-2", category: "Cardio" })).toEqual([]);
  });

  it("altera marca, fornecedor e categoria em massa somente nos equipamentos selecionados", () => {
    let data = saveEquipmentModel(fixture(), { id: "model-2", brandId: "brand", name: "Item XYZ", category: "", notes: "", archived: false });
    data = saveEquipmentModel(data, { id: "model-3", brandId: "brand", name: "Item ABC", category: "", notes: "", archived: false, code: "C3" });
    const changed = bulkUpdateCatalogEquipment(data, ["model", "model-2"], { brandName: "Nova marca", category: "Musculação" });
    const brand = changed.equipmentBrands.find((item) => item.name === "Nova marca");
    expect(changed.equipmentModels.filter((item) => item.brandId === brand?.id && item.category === "Musculação").map((item) => item.id))
      .toEqual(["model", "model-2"]);
    expect(changed.equipmentModels.find((item) => item.id === "model-3")).toEqual(data.equipmentModels.find((item) => item.id === "model-3"));
    expect(() => bulkUpdateCatalogEquipment(data, ["model-2", "model-3"], { supplier: "client:demo-client-1" })).toThrow("Item XYZ");
    expect(bulkUpdateCatalogEquipment(data, ["model-3"], { supplier: "client:demo-client-1" }).equipmentModels.find((item) => item.id === "model-3")?.supplier)
      .toBe("client:demo-client-1");
    expect(() => bulkUpdateCatalogEquipment(data, ["model"], {})).toThrow("Escolha");
  });
  it("sugere o padrão atual do modelo para unidades antigas e permite troca apenas na OS", () => {
    let data = fixture();
    const template = { id: "inspection", title: "Preventiva Esteiras", revision: 1, archived: false, requiredForCheckout: false,
      header: "", footer: "", display: questionnaireDisplaySchema.parse({ equipment: true }),
      questions: [{ id: "report", label: "Relato", kind: "Texto" as const, required: false, options: [] }] };
    data = saveQuestionnaire(data, template);
    data = saveQuestionnaire(data, { ...template, id: "other", title: "Outro modelo" });
    data.equipment[0].model = selectEquipmentModel(data, "model");
    data.orderTypeQuestionnaires = [{ type: "Corretiva", questionnaireId: "other", required: false }];
    expect(equipmentDefaultQuestionnaire(data, data.equipment[0].id, "Corretiva")).toBe("other");
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], questionnaireId: template.id });
    expect(equipmentDefaultQuestionnaire(data, data.equipment[0].id, "Corretiva")).toBe(template.id);
    const selections = [{ equipmentId: data.equipment[0].id, questionnaireId: equipmentDefaultQuestionnaire(data, data.equipment[0].id, "Corretiva") }];
    const linked = orderEquipmentQuestionnaires(data, data.equipment[0].clientId, selections, []);
    expect(linked.checklists[0].templateId).toBe(template.id);
    const override = orderEquipmentQuestionnaires(data, data.equipment[0].clientId, [{ ...selections[0], questionnaireId: "other" }], []);
    expect(override.checklists[0].templateId).toBe("other");
    expect(data.equipmentModels[0].questionnaireId).toBe(template.id);
    data.orders[0].details = { ...getOrderDetails(data.orders[0]), checklists: linked.checklists };
    const changed = saveEquipmentModel(data, { ...data.equipmentModels[0], questionnaireId: "other" });
    expect(changed.orders).toEqual(data.orders);
    expect(equipmentDefaultQuestionnaire(changed, data.equipment[0].id, "Corretiva")).toBe("other");
    expect(validateDatabase(JSON.parse(JSON.stringify(changed))).equipmentModels[0].questionnaireId).toBe("other");
  });
  it("aceita somente padrões ativos por equipamento e limpa o padrão ao arquivar o questionário", () => {
    let data = fixture();
    const template = { id: "inspection", title: "Preventiva", revision: 1, archived: false, requiredForCheckout: false,
      header: "", footer: "", display: questionnaireDisplaySchema.parse({ equipment: true }),
      questions: [{ id: "report", label: "Relato", kind: "Texto" as const, required: false, options: [] }] };
    expect(() => saveEquipmentModel(data, { ...data.equipmentModels[0], questionnaireId: "missing" })).toThrow("questionário ativo");
    data = saveQuestionnaire(data, template);
    data = saveQuestionnaire(data, { ...template, id: "general", display: { ...template.display, equipment: false } });
    expect(() => saveEquipmentModel(data, { ...data.equipmentModels[0], questionnaireId: "general" })).toThrow("por equipamento");
    data = saveEquipmentModel(data, { ...data.equipmentModels[0], questionnaireId: template.id });
    expect(() => saveQuestionnaire(data, { ...template, display: { ...template.display, equipment: false } })).toThrow("Remova o vínculo");
    const archived = archiveQuestionnaire(data, template.id);
    expect(archived.equipmentModels[0].questionnaireId).toBe("");
    expect(archived.orders).toEqual(data.orders);
    expect(() => saveEquipmentModel(archived, { ...data.equipmentModels[0] })).toThrow("questionário ativo");
    expect(equipmentDefaultQuestionnaire(archived, archived.equipment[0].id, "Corretiva")).toBe("");
  });
  it("abre bases antigas sem catálogo e mantém seleções opcionais", () => {
    const { equipmentBrands: _brands, equipmentModels: _models, ...legacy } = demoDatabase();
    const data = validateDatabase(legacy);
    expect(data.equipmentBrands).toEqual([]);
    expect(data.equipmentModels).toEqual([]);
    expect(data.equipment[0].model).toBeUndefined();
    expect(getOrderDetails(data.orders[0]).equipmentModels).toEqual([]);
    expect(data.quotes[0].equipmentModels).toEqual([]);
  });
  it("cadastra a marca antes dos modelos e mantém modelos dentro da marca", () => {
    const data = fixture();
    expect(data.equipmentBrands).toHaveLength(1);
    expect(data.equipmentModels[0]).toMatchObject({ brandId: "brand", name: "Esteira X" });
    expect(() => saveEquipmentModel(data, { ...data.equipmentModels[0], brandId: "missing" })).toThrow("marca ativa");
    expect(() => validateDatabase({ ...data, equipmentBrands: [] })).toThrow("marca válida");
  });
  it("impede nomes duplicados por marca sem impedir o mesmo modelo em outra marca", () => {
    const data = fixture();
    expect(() => saveEquipmentBrand(data, { id: "second", name: " MARCA TESTE ", archived: false })).toThrow("Já existe uma marca");
    expect(() => saveEquipmentModel(data, { ...data.equipmentModels[0], id: "second", name: " ESTEIRA X " })).toThrow("Já existe um modelo");
    const other = saveEquipmentBrand(data, { id: "other", name: "Outra marca", archived: false });
    expect(saveEquipmentModel(other, { ...data.equipmentModels[0], id: "other-model", brandId: "other" }).equipmentModels).toHaveLength(2);
  });
  it("edita e arquiva sem remover cadastros ou permitir novas seleções arquivadas", () => {
    const data = fixture();
    const selection = selectEquipmentModel(data, "model");
    data.equipment[0].model = selection;
    data.orders[0].details = { ...getOrderDetails(data.orders[0]), equipmentModels: [selection] };
    data.quotes[0].equipmentModels = [selection];
    const renamed = saveEquipmentModel(data, { ...data.equipmentModels[0], name: "Novo nome" });
    expect(renamed.equipment[0].model?.name).toBe("Esteira X");
    expect(renamed.quotes[0].equipmentModels[0].name).toBe("Esteira X");
    const archived = saveEquipmentModel(renamed, { ...renamed.equipmentModels[0], archived: true });
    expect(() => selectEquipmentModel(archived, "model")).toThrow("indisponível");
    expect(archived.orders).toEqual(renamed.orders);
    const restored = saveEquipmentModel(archived, { ...archived.equipmentModels[0], archived: false });
    expect(selectEquipmentModel(restored, "model").name).toBe("Novo nome");
    const brandArchived = saveEquipmentBrand(restored, { ...restored.equipmentBrands[0], archived: true });
    expect(() => selectEquipmentModel(brandArchived, "model")).toThrow("indisponível");
    expect(() => saveEquipmentModel(brandArchived, brandArchived.equipmentModels[0])).toThrow("marca ativa");
  });
  it("vincula modelos a clientes e permite tarefas e orçamentos sem unidade física cadastrada", () => {
    const data = fixture();
    const selection = selectEquipmentModel(data, "model");
    data.equipment[0].model = selection;
    data.orders[0].equipmentId = "";
    data.orders[0].details = { ...getOrderDetails(data.orders[0]), equipmentModels: [{ ...selection, quantity: 3, purpose: "Montagem" }] };
    data.quotes[0].equipmentModels = [{ ...selection, quantity: 2 }];
    const restored = validateDatabase(JSON.parse(JSON.stringify(data)));
    expect(restored.equipment[0].model).toMatchObject({ modelId: "model", brand: "Marca teste" });
    expect(getOrderDetails(restored.orders[0]).equipmentModels[0]).toMatchObject({ quantity: 3, purpose: "Montagem" });
    expect(restored.orders[0].equipmentId).toBe("");
    expect(restored.quotes[0].equipmentModels[0].quantity).toBe(2);
  });
  it("copia os equipamentos do orçamento aprovado para a OS e preserva seleções na réplica", () => {
    const data = fixture();
    data.quotes[0].status = "Aprovado";
    data.quotes[0].equipmentModels = [{ ...selectEquipmentModel(data, "model"), quantity: 4, purpose: "Montagem" }];
    const converted = convertQuote(data, data.quotes[0].id);
    const generated = converted.orders.at(-1)!;
    expect(getOrderDetails(generated).equipmentModels).toEqual(data.quotes[0].equipmentModels);
    expect(generated.equipmentId).toBe("");
    const replicated = replicateOrder(converted, generated.id, "2026-11-20", "09:00");
    expect(getOrderDetails(replicated.orders.at(-1)!).equipmentModels).toEqual(data.quotes[0].equipmentModels);
    getOrderDetails(generated).equipmentModels[0].quantity = 1;
    expect(data.quotes[0].equipmentModels[0].quantity).toBe(4);
  });
  it("valida quantidade e finalidade sem alterar regras de preço dos orçamentos", () => {
    const data = fixture();
    const selection = selectEquipmentModel(data, "model");
    for (const quantity of [0, -1, 0.5, 10001])
      expect(() => validateDatabase({ ...data, quotes: [{ ...data.quotes[0], equipmentModels: [{ ...selection, quantity }] }] })).toThrow();
    expect(() => validateDatabase({ ...data, quotes: [{ ...data.quotes[0], equipmentModels: [{ ...selection, purpose: "inválido" }] }] })).toThrow();
    expect(() => validateDatabase({ ...data, quotes: [{ ...data.quotes[0], equipmentModels: [selection], items: [] }] })).toThrow();
  });
  it("permite projetar o histórico de modelos no mobile sem expor o catálogo inteiro", () => {
    const data = fixture();
    const selection = selectEquipmentModel(data, "model");
    data.equipment[0].model = selection;
    data.orders[0].details = { ...getOrderDetails(data.orders[0]), equipmentModels: [selection] };
    const snapshot = mobileSnapshotSchema.parse({
      payload: { ...data, equipmentBrands: [], equipmentModels: [] },
      revision: 1, name: "Técnico", role: "technician",
    });
    expect(snapshot.payload.equipment[0].model?.brand).toBe("Marca teste");
    expect(getOrderDetails(snapshot.payload.orders[0]).equipmentModels[0]).toEqual(selection);
  });
});
