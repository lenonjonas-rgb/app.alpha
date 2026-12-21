import { z } from "zod";
import { assemblyServiceId, localDay, makeId, nextCode, shiftDay, supplierEquipmentKey, supplierEquipmentSchema, validateDatabase } from "./domain";
import type { Database, Line, Quote } from "./domain";

export type ProposalRow = { code: string; description: string; quantity: string };
export type AssemblyRow = ProposalRow & { price?: string };
export type ImportMode = "catalog" | "quote";

export function proposalSearchKey(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function proposalIssuers(data: Database) {
  return [
    ...(data.finance.purchasing?.suppliers ?? []).filter((company) => company.active)
      .map((company) => ({ ...company, value: `supplier:${company.id}`, kind: "Fornecedor" })),
    ...data.clients.filter((company) => company.active)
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
  return new Map(data.supplierEquipment.map((item) => [supplierEquipmentKey(item.company, item.code), item]));
}

export function assemblyPriceCents(value: string) {
  const text = value.trim();
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.replace(",", ".").split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents > 0 && cents <= 100_000_000 ? cents : null;
}

const rowSchema = z.object({
  code: supplierEquipmentSchema.shape.code,
  description: supplierEquipmentSchema.shape.description,
  quantity: z.string().trim().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(10000)),
});

export function saveAssemblyImport(data: Database, input: {
  mode: ImportMode; company: string; rows: AssemblyRow[]; clientId: string; quoteId: string;
}): Database {
  if (!proposalIssuers(data).some((item) => item.value === input.company))
    throw new Error("Selecione a empresa emitente da proposta.");
  if (input.rows.length < 1 || input.rows.length > 500)
    throw new Error("Informe de 1 a 500 linhas de equipamentos por importação.");
  const catalog = catalogByCode(data);
  const items = new Map<string, Line>();
  const confirmed = new Map<string, { description: string; price: number }>();
  for (const [index, raw] of input.rows.entries()) {
    const row = rowSchema.safeParse(raw);
    if (!row.success) throw new Error(`Linha ${index + 1}: confira código, descrição e quantidade inteira (1 a 10.000).`);
    const { code, description, quantity } = row.data;
    const key = supplierEquipmentKey(input.company, code);
    const existing = catalog.get(key);
    if (input.mode === "catalog") {
      const price = raw.price === undefined ? existing?.assemblyPrice : assemblyPriceCents(raw.price);
      if (!price) throw new Error(`Informe o preço unitário de montagem para ${code} (ex.: 150,00).`);
      const previous = confirmed.get(key);
      if (previous && (previous.description !== description || previous.price !== price))
        throw new Error(`Há descrições ou preços diferentes para o código ${code}. Confira as linhas repetidas.`);
      confirmed.set(key, { description, price });
      catalog.set(key, { id: existing?.id ?? makeId(), company: input.company, code, description, assemblyPrice: price });
    } else {
      if (!existing) throw new Error(`Código ${code} não cadastrado para esta empresa. Cadastre-o antes de gerar o orçamento.`);
      const previous = items.get(key);
      const count = quantity + (previous?.quantity ?? 0);
      if (count > 10000) throw new Error(`A quantidade total de ${code} excede 10.000.`);
      items.set(key, {
        id: previous?.id ?? makeId(), kind: "servico", referenceId: assemblyServiceId,
        name: `Montagem — ${existing.code} · ${existing.description}`, quantity: count, price: existing.assemblyPrice,
      });
    }
  }
  if (input.mode === "catalog") return validateDatabase({ ...data, supplierEquipment: [...catalog.values()] });
  if (!data.clients.some((client) => client.id === input.clientId && client.active))
    throw new Error("Selecione o cliente que receberá a montagem.");
  const date = localDay();
  const quote: Quote = {
    id: input.quoteId, code: nextCode(data.quotes, "ORC"), clientId: input.clientId, date, expires: shiftDay(date, 15),
    status: "Rascunho", items: [...items.values()], discount: 0, notes: "", orderId: "", salesOrderId: "", equipmentModels: [],
  };
  const services = data.services.some((service) => service.id === assemblyServiceId)
    ? data.services : [...data.services, { id: assemblyServiceId, name: "Montagem de equipamentos", price: 0 }];
  return validateDatabase({ ...data, services, quotes: [...data.quotes, quote] });
}
