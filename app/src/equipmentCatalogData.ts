import { equipmentBrandSchema, equipmentModelSchema, equipmentNumberAllocator, getOrderDetails, localDay, makeId, validateDatabase } from "./domain";
import type { Database, EquipmentBrand, EquipmentModel, EquipmentSelection } from "./domain";
import { maintenanceContractLifecycle } from "./maintenanceContracts";
import { detectEquipmentCategory } from "./equipmentCategories";
import { z } from "zod";

export function saveEquipmentBrand(data: Database, input: EquipmentBrand): Database {
  const brand = equipmentBrandSchema.parse(input);
  return validateDatabase({
    ...data,
    equipmentBrands: data.equipmentBrands.some((item) => item.id === brand.id)
      ? data.equipmentBrands.map((item) => item.id === brand.id ? brand : item)
      : [...data.equipmentBrands, brand],
  });
}

export function saveEquipmentModel(data: Database, input: EquipmentModel): Database {
  const model = equipmentModelSchema.parse(input);
  if (!data.equipmentBrands.some((item) => item.id === model.brandId && !item.archived))
    throw new Error("Selecione uma marca ativa.");
  if (model.questionnaireId && !data.questionnaires.some((item) => item.id === model.questionnaireId && !item.archived && item.display.equipment))
    throw new Error("Selecione um questionário ativo que permita resposta por equipamento.");
  if (model.supplier && !model.code)
    throw new Error("Informe o código do equipamento usado pelo fornecedor.");
  return validateDatabase({
    ...data,
    equipmentModels: data.equipmentModels.some((item) => item.id === model.id)
      ? data.equipmentModels.map((item) => item.id === model.id ? model : item)
      : [...data.equipmentModels, model],
  });
}

export function selectEquipmentModel(data: Database, modelId: string): EquipmentSelection {
  const model = data.equipmentModels.find((item) => item.id === modelId && !item.archived);
  const brand = data.equipmentBrands.find((item) => item.id === model?.brandId && !item.archived);
  if (!model || !brand) throw new Error("Modelo de equipamento indisponível. Selecione um modelo ativo.");
  return {
    modelId: model.id, brandId: brand.id, brand: brand.name, name: model.name, category: model.category,
    line: model.line ?? "",
    quantity: 1, purpose: "Manutenção",
  };
}

export { equipmentNumberAllocator, formatClientEquipmentNumber, formatEquipmentNumber } from "./domain";

export function proposalSearchKey(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function issuerNames(data: Database) {
  return new Map<string, string>([
    ...(data.finance.purchasing?.suppliers ?? []).map((item) => [`supplier:${item.id}`, item.name] as const),
    ...data.clients.map((item) => [`client:${item.id}`, item.name] as const),
  ]);
}

export function catalogRows(data: Database, query: string, archived: boolean, filters: { brandId?: string; category?: string } = {}) {
  const brands = new Map(data.equipmentBrands.map((item) => [item.id, item]));
  const issuers = issuerNames(data);
  const search = proposalSearchKey(query);
  return data.equipmentModels.map((model) => {
    const brand = brands.get(model.brandId);
    return { model, brand: brand?.name ?? "", brandArchived: !!brand?.archived, supplier: model.supplier ? issuers.get(model.supplier) ?? "" : "" };
  }).filter((row) => (row.model.archived || row.brandArchived) === archived &&
    (!filters.brandId || row.model.brandId === filters.brandId) &&
    (filters.category === undefined || filters.category === "*" || row.model.category === filters.category) &&
    proposalSearchKey([row.model.code, row.model.name, row.brand, row.model.line, row.model.category, row.supplier].join(" ")).includes(search))
    .sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR") || (a.model.line ?? "").localeCompare(b.model.line ?? "", "pt-BR") ||
      a.model.name.localeCompare(b.model.name, "pt-BR"));
}

export function findOrCreateBrand(data: Database, name: string): { data: Database; brandId: string } {
  const brandName = name.trim();
  if (!brandName) throw new Error("Informe a marca do equipamento.");
  const existing = data.equipmentBrands.find((item) => item.name.trim().toLocaleLowerCase("pt-BR") === brandName.toLocaleLowerCase("pt-BR"));
  if (existing?.archived) throw new Error(`A marca ${existing.name} está arquivada. Restaure-a antes de cadastrar equipamentos nela.`);
  if (existing) return { data, brandId: existing.id };
  const brand = { id: makeId(), name: brandName, archived: false };
  return { data: saveEquipmentBrand(data, brand), brandId: brand.id };
}

export function saveCatalogEquipment(data: Database, input: EquipmentModel, brandName: string): Database {
  const { data: withBrand, brandId } = findOrCreateBrand(data, brandName);
  return saveEquipmentModel(withBrand, { ...input, brandId, category: input.category || detectEquipmentCategory(input.name) });
}

export type CatalogBulkChanges = { brandName?: string; supplier?: string; category?: string };

export function bulkUpdateCatalogEquipment(data: Database, ids: string[], changes: CatalogBulkChanges): Database {
  const selected = new Set(ids);
  const targets = data.equipmentModels.filter((model) => selected.has(model.id));
  if (!targets.length) throw new Error("Selecione ao menos um equipamento.");
  if (changes.brandName === undefined && changes.supplier === undefined && changes.category === undefined)
    throw new Error("Escolha a marca, o fornecedor ou a categoria para alterar.");
  if (changes.supplier) {
    const missing = targets.filter((model) => !model.code?.trim()).map((model) => model.name);
    if (missing.length) throw new Error(`Informe o código do fornecedor antes de definir o fornecedor: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? ` e mais ${missing.length - 5}` : ""}.`);
  }
  let current = data, brandId: string | undefined;
  if (changes.brandName !== undefined) ({ data: current, brandId } = findOrCreateBrand(current, changes.brandName));
  return validateDatabase({
    ...current,
    equipmentModels: current.equipmentModels.map((model) => !selected.has(model.id) ? model : equipmentModelSchema.parse({
      ...model,
      ...(brandId ? { brandId } : {}),
      ...(changes.supplier !== undefined ? { supplier: changes.supplier } : {}),
      ...(changes.category !== undefined ? { category: changes.category } : {}),
    })),
  });
}

const linksSchema = z.array(z.object({
  modelId: z.string().min(1),
  quantity: z.number().int().min(1).max(10000),
})).min(1);

export function linkClientEquipment(data: Database, clientId: string, input: { modelId: string; quantity: number }[]): Database {
  const client = data.clients.find((item) => item.id === clientId);
  if (!client?.active) throw new Error("Selecione um cliente ativo para vincular equipamentos.");
  const links = linksSchema.parse(input);
  if (new Set(links.map((item) => item.modelId)).size !== links.length)
    throw new Error("Modelo duplicado na seleção. Ajuste a quantidade.");
  const next = equipmentNumberAllocator(data);
  const equipment = links.flatMap((link) => {
    const { quantity: _quantity, purpose: _purpose, ...model } = selectEquipmentModel(data, link.modelId);
    return Array.from({ length: link.quantity }, () => {
      const { number, assetCode } = next(clientId);
      return {
        id: makeId(), number, assetCode, serial: assetCode, clientId,
        name: model.name, category: model.category, warranty: "", notes: "", model: { ...model },
      };
    });
  });
  return validateDatabase({ ...data, equipment: [...data.equipment, ...equipment] });
}

/** Active catalog models a proposal line refers to: same code first, otherwise same description. */
export function matchProposalModels(data: Database, row: { code: string; description: string }) {
  const active = data.equipmentModels.filter((model) => !model.archived &&
    data.equipmentBrands.some((brand) => brand.id === model.brandId && !brand.archived));
  const code = row.code.normalize("NFKC").trim().toUpperCase();
  const byCode = code ? active.filter((model) => model.code?.normalize("NFKC").trim().toUpperCase() === code) : [];
  if (byCode.length) return byCode;
  const name = proposalSearchKey(row.description);
  return name ? active.filter((model) => proposalSearchKey(model.name) === name) : [];
}

/** Sums the quantities of the file lines that point to the same catalog model. */
export function proposalLinks(rows: { modelId: string; quantity: string; code: string }[]) {
  const totals = new Map<string, number>();
  for (const [index, row] of rows.entries()) {
    const label = row.code.trim() || `linha ${index + 1}`;
    if (!row.modelId) throw new Error(`Escolha o equipamento do catálogo para ${label}.`);
    if (!/^\d+$/.test(row.quantity.trim()) || Number(row.quantity) < 1)
      throw new Error(`Informe uma quantidade inteira maior que zero para ${label}.`);
    totals.set(row.modelId, (totals.get(row.modelId) ?? 0) + Number(row.quantity));
  }
  if (!totals.size) throw new Error("Nenhum equipamento para vincular.");
  return [...totals].map(([modelId, quantity]) => ({ modelId, quantity }));
}

export function clientEquipmentHistory(data: Database, clientId: string, equipmentId: string) {
  if (!data.equipment.some((item) => item.id === equipmentId && item.clientId === clientId))
    throw new Error("Equipamento não vinculado a este cliente.");
  return data.orders.filter((order) => order.clientId === clientId &&
    (order.equipmentId === equipmentId || getOrderDetails(order).equipmentIds.includes(equipmentId)))
    .toSorted((a, b) => `${b.date}T${b.time}`.localeCompare(`${a.date}T${a.time}`));
}

export function unlinkClientEquipment(data: Database, clientId: string, equipmentIds: string | string[]): Database {
  const ids = new Set(typeof equipmentIds === "string" ? [equipmentIds] : equipmentIds);
  if (!ids.size) throw new Error("Selecione pelo menos um equipamento para desvincular.");
  const units = data.equipment.filter((item) => ids.has(item.id) && item.clientId === clientId && !item.unlinked);
  if (units.length !== ids.size) throw new Error("Equipamento não está vinculado a este cliente.");
  const today = localDay();
  for (const unit of units) {
    const contract = data.maintenanceContracts.find((item) => item.clientId === clientId &&
      item.equipmentIds.includes(unit.id) && item.endsOn >= today && maintenanceContractLifecycle(item) !== "Cancelado");
    if (contract) throw new Error(`O equipamento ${unit.name} (${unit.assetCode ?? unit.serial}) ainda está coberto pelo contrato ${contract.name}. Revise o contrato antes de desvincular.`);
  }
  return validateDatabase({
    ...data,
    equipment: data.equipment.map((item) => ids.has(item.id) ? { ...item, unlinked: true } : item),
  });
}
