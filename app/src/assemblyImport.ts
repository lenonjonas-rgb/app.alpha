import { z } from "zod";
import { assemblyServiceId, localDay, makeId, nextCode, shiftDay, supplierEquipmentKey, supplierEquipmentSchema, validateDatabase } from "./domain";
import type { Database, EquipmentModel, EquipmentSelection, Line, Quote } from "./domain";
import { findOrCreateBrand, proposalSearchKey, selectEquipmentModel } from "./equipmentCatalogData";

export type ProposalRow = { code: string; description: string; quantity: string };
export type AssemblyRow = ProposalRow & { price?: string };
export type ImportMode = "catalog" | "quote";

export { proposalSearchKey };

export function proposalIssuers(data: Database) {
  return [
    ...(data.finance.purchasing?.suppliers ?? []).filter((company) => company.active)
      .map((company) => ({ ...company, value: `supplier:${company.id}`, kind: "Fornecedor" })),
    ...data.clients.filter((company) => company.active && company.group.trim().toLocaleLowerCase("pt-BR") === "revendedor")
      .map((company) => ({ ...company, value: `client:${company.id}`, kind: "Cliente" })),
  ];
}

export function detectProposalIssuer(data: Database, text: string) {
  const labeled = text.split("\n").filter((line) => /^(?:emitente|fornecedor|fabricante|vendedor)\s*[:-]/i.test(line.trim())).join("\n");
  const header = (labeled || text.slice(0, 2500)).split(/\n\s*(?:cliente|destinat[aá]rio|comprador)\b/i)[0];
  const words = ` ${proposalSearchKey(header)} `;
  const documents = new Set((header.match(/\b(?:[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2}|\d{14})\b/gi) ?? [])
    .map((value) => value.replace(/[^a-z0-9]/gi, "").toUpperCase()));
  const matches = proposalIssuers(data).filter((company) => {
    const name = proposalSearchKey(company.name);
    return documents.has(company.document.replace(/[^a-z0-9]/gi, "").toUpperCase())
      || (name.length >= 5 && words.includes(` ${name} `));
  });
  if (matches.length === 1) return matches[0].value;
  return "";
}

export function catalogByCode(data: Database) {
  return new Map(data.equipmentModels.filter((item) => item.code && item.supplier)
    .map((item) => [supplierEquipmentKey(item.supplier!, item.code!), item]));
}

export function newCatalogRows<T extends AssemblyRow>(data: Database, company: string, rows: T[]): T[] {
  const catalog = catalogByCode(data);
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = supplierEquipmentKey(company, row.code);
    if (catalog.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function assemblyPriceCents(value: string) {
  const text = value.trim();
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

const catalogRowSchema = z.object({
  code: supplierEquipmentSchema.shape.code,
  description: supplierEquipmentSchema.shape.description,
});
const quoteRowSchema = catalogRowSchema.extend({
  quantity: z.string().trim().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(10000)),
});

export function saveAssemblyImport(data: Database, input: {
  mode: ImportMode; company: string; rows: AssemblyRow[]; clientId: string; quoteId: string; brand?: string; line?: string;
}): Database {
  if (!proposalIssuers(data).some((item) => item.value === input.company))
    throw new Error("Selecione a empresa emitente da proposta.");
  if (input.rows.length < 1 || input.rows.length > 500)
    throw new Error("Informe de 1 a 500 linhas de equipamentos por importação.");
  const existingCatalog = catalogByCode(data);
  const models: EquipmentModel[] = [];
  const items = new Map<string, Line>();
  const selections = new Map<string, EquipmentSelection>();
  const seenCatalog = new Set<string>();
  let current = data, brandId = "";
  if (input.mode === "catalog") ({ data: current, brandId } = findOrCreateBrand(data, input.brand ?? ""));
  for (const [index, raw] of input.rows.entries()) {
    if (input.mode === "catalog") {
      const code = supplierEquipmentSchema.shape.code.safeParse(raw.code);
      if (!code.success) throw new Error(`Linha ${index + 1}: informe um código válido.`);
      const key = supplierEquipmentKey(input.company, code.data);
      if (existingCatalog.has(key) || seenCatalog.has(key)) continue;
      const row = catalogRowSchema.safeParse(raw);
      if (!row.success) throw new Error(`Linha ${index + 1}: confira código e descrição.`);
      const price = raw.price === undefined ? null : assemblyPriceCents(raw.price);
      if (!price) throw new Error(`Informe o preço unitário de montagem para ${code.data} (ex.: 150,00).`);
      seenCatalog.add(key);
      models.push({
        id: makeId(), brandId, name: row.data.description, category: "", line: input.line?.trim() ?? "", notes: "",
        archived: false, code: row.data.code, supplier: input.company, assemblyPrice: price,
      });
      continue;
    }
    const row = quoteRowSchema.safeParse(raw);
    if (!row.success) throw new Error(`Linha ${index + 1}: confira código, descrição e quantidade inteira (1 a 10.000).`);
    const { code, quantity } = row.data;
    const key = supplierEquipmentKey(input.company, code);
    const existing = existingCatalog.get(key);
    if (!existing) throw new Error(`Código ${code} não cadastrado para esta empresa. Cadastre-o antes de gerar o orçamento.`);
    if (existing.archived || !data.equipmentBrands.some((brand) => brand.id === existing.brandId && !brand.archived))
      throw new Error(`O equipamento ${code} está arquivado. Restaure-o antes de gerar o orçamento.`);
    if (!existing.assemblyPrice) throw new Error(`Informe o preço de montagem do equipamento ${code} no cadastro.`);
    const previous = items.get(key);
    const count = quantity + (previous?.quantity ?? 0);
    if (count > 10000) throw new Error(`A quantidade total de ${code} excede 10.000.`);
    items.set(key, {
      id: previous?.id ?? makeId(), kind: "servico", referenceId: assemblyServiceId,
      name: `Montagem — ${existing.code} · ${existing.name}`, quantity: count, price: existing.assemblyPrice,
    });
    selections.set(key, { ...selectEquipmentModel(data, existing.id), quantity: count, purpose: "Montagem" });
  }
  if (input.mode === "catalog")
    return models.length ? validateDatabase({ ...current, equipmentModels: [...current.equipmentModels, ...models] }) : data;
  if (!data.clients.some((client) => client.id === input.clientId && client.active))
    throw new Error("Selecione o cliente que receberá a montagem.");
  const date = localDay();
  const quote: Quote = {
    id: input.quoteId, code: nextCode(data.quotes, "ORC"), clientId: input.clientId, date, expires: shiftDay(date, 15),
    status: "Rascunho", items: [...items.values()], discount: 0, notes: "", orderId: "", salesOrderId: "",
    equipmentModels: [...selections.values()],
  };
  const services = data.services.some((service) => service.id === assemblyServiceId)
    ? data.services : [...data.services, { id: assemblyServiceId, name: "Montagem de equipamentos", price: 0 }];
  return validateDatabase({ ...data, services, quotes: [...data.quotes, quote] });
}
