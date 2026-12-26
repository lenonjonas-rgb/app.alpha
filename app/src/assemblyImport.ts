import { z } from "zod";
import { assemblyServiceId, localDay, makeId, nextDocumentCode, shiftDay, supplierEquipmentKey, supplierEquipmentSchema, validateDatabase } from "./domain";
import type { Database, EquipmentModel, EquipmentSelection, Line, Quote } from "./domain";
import { findOrCreateBrand, proposalSearchKey, selectEquipmentModel } from "./equipmentCatalogData";
import { detectEquipmentCategory } from "./equipmentCategories";
import { formatCnpj, isValidCnpj } from "./cnpj";
import type { CompanyRegistration } from "./cnpj";
import { formatCpf, isValidCpf } from "./cpf";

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

const documentPattern = /\b(?:[A-Z0-9]{2}\.[A-Z0-9]{3}\.[A-Z0-9]{3}\/[A-Z0-9]{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|\d{14}|\d{11})\b/gi;
const normalizedDocument = (value: string) => value.replace(/[^a-z0-9]/gi, "").toUpperCase();

function matchesCompany(text: string, company: { name: string; document: string }) {
  const words = ` ${proposalSearchKey(text)} `;
  const documents = new Set((text.match(documentPattern) ?? []).map(normalizedDocument));
  const document = normalizedDocument(company.document);
  const name = proposalSearchKey(company.name);
  return (!!document && documents.has(document)) || (name.length >= 5 && words.includes(` ${name} `));
}

export function detectProposalIssuer(data: Database, text: string) {
  const labeled = text.split("\n").filter((line) => /^(?:emitente|fornecedor|fabricante|vendedor)\s*[:-]/i.test(line.trim())).join("\n");
  const header = (labeled || text.slice(0, 2500)).split(/\n\s*(?:cliente|destinat[aá]rio|comprador)\b/i)[0];
  const matches = proposalIssuers(data).filter((company) => matchesCompany(header, company));
  if (matches.length === 1) return matches[0].value;
  return "";
}

/** Client billed for the assembly: the issuer itself, or the client with the same document/name as the supplier. */
export function serviceClientForIssuer(data: Database, issuer: string) {
  const company = proposalIssuers(data).find((item) => item.value === issuer);
  if (!company) return "";
  if (issuer.startsWith("client:")) return company.id;
  const document = normalizedDocument(company.document);
  const matches = data.clients.filter((client) => client.active &&
    (document ? normalizedDocument(client.document) === document : proposalSearchKey(client.name) === proposalSearchKey(company.name)));
  return matches.length === 1 ? matches[0].id : "";
}

/** Client that receives the assembly, read from the "Cliente/Destinatário/Local de montagem" sections of the proposal. */
export function detectProposalRecipient(data: Database, text: string, excludeClientId = "") {
  const sections = text.split(/(?:^|\n)[^\S\n]*(?:cliente|destinat[aá]rio|comprador|local\s+d[aeo]\s+(?:montagem|entrega|instala[cç][aã]o)|entregar\s+em)\b/i).slice(1);
  if (!sections.length) return "";
  const segment = sections.map((section) => section.slice(0, 600)).join("\n");
  const matches = data.clients.filter((client) => client.active && client.id !== excludeClientId && matchesCompany(segment, client));
  return matches.length === 1 ? matches[0].id : "";
}

export type ProposalClientDraft = {
  name: string; document: string; phone: string; email: string; address: string; city: string; state: string; group: string;
  number: string; complement: string; district: string; postalCode: string;
};
export const newProposalClient = "__new__";
export const emptyProposalClient = (group = ""): ProposalClientDraft =>
  ({ name: "", document: "", phone: "", email: "", address: "", city: "", state: "", group, number: "", complement: "", district: "", postalCode: "" });

/** Same layout used by the CNPJ lookup: "street, number · complement · district · city - UF · CEP". */
export function proposalClientAddress(draft: ProposalClientDraft) {
  const street = draft.address.trim(), number = draft.number.trim();
  const city = [draft.city.trim(), draft.state.trim().toUpperCase()].filter(Boolean).join(" - ");
  const cep = draft.postalCode.replace(/\D/g, "");
  const structured = number || draft.complement.trim() || draft.district.trim() || cep;
  return [
    [street, number].filter(Boolean).join(", "), draft.complement.trim(), draft.district.trim(),
    structured ? city : "", cep && !street.includes(cep.slice(0, 5)) ? `CEP ${cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep}` : "",
  ].filter(Boolean).join(" · ");
}

const states = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));
const fieldLabel = /\b(?:cnpj|cpf|i\.?\s?e\.?|inscri[cç][aã]o|tel(?:efone)?|fone|celular|whats\s?app|e-?mail|endere[cç]o|cep|cidade|bairro|contato|site)\b/i;
const cleanValue = (value: string) => value.replace(/\s+/g, " ").replace(/^[\s:;,.–—-]+|[\s:;,–—-]+$/g, "").trim();

function proposalSection(text: string, role: "issuer" | "recipient") {
  if (role === "issuer") {
    const labeled = text.split("\n").filter((line) => /^(?:emitente|fornecedor|fabricante|vendedor)\s*[:-]/i.test(line.trim())).join("\n");
    return (labeled || text.slice(0, 2500)).split(/\n\s*(?:cliente|destinat[aá]rio|comprador)\b/i)[0].slice(0, 1200);
  }
  const match = /(?:^|\n)[^\S\n]*(?:cliente|destinat[aá]rio|comprador|local\s+d[aeo]\s+(?:montagem|entrega|instala[cç][aã]o)|entregar\s+em)\b/i.exec(text);
  if (!match) return "";
  return text.slice(match.index + match[0].length, match.index + match[0].length + 800)
    .split(/\n\s*(?:item|itens|c[oó]digo|descri[cç][aã]o|produtos?|equipamentos?|qtd\.?|quantidade)\b/i)[0];
}

/** Reads name, document and contact data of the issuer or of the client receiving the assembly from the proposal text. */
export function extractProposalParty(text: string, role: "issuer" | "recipient"): ProposalClientDraft {
  const section = proposalSection(text, role);
  const draft = emptyProposalClient(role === "issuer" ? "Revendedor" : "");
  if (!section.trim()) return draft;
  const lines = section.split("\n").map((line) => line.trim()).filter(Boolean);
  const documents = (section.match(documentPattern) ?? []).map(normalizedDocument)
    .filter((value) => (value.length === 14 && isValidCnpj(value)) || (value.length === 11 && isValidCpf(value)));
  const document = documents.find((value) => value.length === 14) ?? documents[0] ?? "";
  draft.document = document.length === 14 ? formatCnpj(document) : document.length === 11 ? formatCpf(document) : "";
  draft.email = section.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0].toLowerCase() ?? "";
  draft.phone = cleanValue(section.match(/(?:\+?55\s*)?\(?\b\d{2}\)?\s*9?\s?\d{4}[-\s]\d{4}\b/)?.[0] ?? "");
  const labeledLine = (pattern: RegExp) => {
    for (const line of lines) {
      const match = pattern.exec(line);
      if (match) return cleanValue(line.slice(match.index + match[0].length).split(fieldLabel)[0]);
    }
    return "";
  };
  draft.address = labeledLine(/\bendere[cç]o\s*[:-]?/i) ||
    cleanValue(lines.find((line) => /\b(?:rua|r\.|av\.?|avenida|rodovia|rod\.|estrada|alameda|travessa|pra[cç]a|servid[aã]o)\s/i.test(line))?.split(fieldLabel)[0] ?? "");
  const cep = section.match(/\b\d{5}-?\d{3}\b/)?.[0];
  if (cep) draft.postalCode = cep;
  for (const match of section.matchAll(/([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ .'-]{1,40}?)\s*[-/]\s*([A-Z]{2})\b/g)) {
    if (!states.has(match[2])) continue;
    draft.city = cleanValue(match[1].split(/[,·]/).at(-1) ?? "").replace(/^(?:cidade|munic[ií]pio)\s*[:-]?\s*/i, "");
    draft.state = match[2];
    break;
  }
  const labeledName = labeledLine(/\b(?:raz[aã]o\s+social|nome(?:\s+fantasia)?|empresa|emitente|fornecedor|fabricante|vendedor)\s*[:-]/i);
  const firstLine = role === "recipient" ? cleanValue(section.split("\n")[0].split(fieldLabel)[0]) : "";
  const fallback = lines.map((line) => cleanValue(line.split(fieldLabel)[0]))
    .find((line) => line.length >= 3 && /[A-Za-zÀ-ÿ]{3}/.test(line) && !/^(?:proposta|or[cç]amento|pedido|data|p[aá]gina|validade)\b/i.test(line));
  draft.name = (labeledName || firstLine || fallback || "").slice(0, 160);
  return draft;
}

/** Fills the draft with the public CNPJ registration; the address number and complement typed by the user are kept. */
export function applyCnpjRegistration(draft: ProposalClientDraft, registration: CompanyRegistration): ProposalClientDraft {
  const place = registration.addressDetails;
  const next = mergeProposalClient(draft, {
    name: registration.tradeName || registration.legalName, phone: registration.phone, email: registration.email,
  });
  if (!place?.street) return mergeProposalClient(next, { address: registration.address });
  return {
    ...next, address: place.street, district: place.district || next.district, postalCode: place.postalCode || next.postalCode,
    city: place.city || next.city, state: place.state || next.state,
    number: next.number.trim() || place.number, complement: next.complement.trim() || place.complement,
  };
}

/** Fills only blank fields of the draft. */
export function mergeProposalClient(draft: ProposalClientDraft, extra: Partial<ProposalClientDraft>): ProposalClientDraft {
  const next = { ...draft };
  for (const key of Object.keys(next) as (keyof ProposalClientDraft)[])
    if (!next[key].trim() && extra[key]?.trim()) next[key] = extra[key]!.trim();
  return next;
}

/** Draft for the client billed for the service, based on the registered issuer and on the proposal header. */
export function issuerClientDraft(data: Database, issuer: string, text: string): ProposalClientDraft {
  const company = proposalIssuers(data).find((item) => item.value === issuer);
  const fromText = extractProposalParty(text, "issuer");
  if (!company) return fromText;
  const document = normalizedDocument(company.document);
  return mergeProposalClient({
    ...emptyProposalClient("Revendedor"), name: company.name,
    document: document.length === 14 ? formatCnpj(document) : document.length === 11 ? formatCpf(document) : company.document,
    phone: company.phone, email: company.email, address: company.address,
  }, fromText);
}

/** Returns the client id for the selection, creating the client from the proposal data when requested. */
function resolveProposalClient(data: Database, selected: string, draft: ProposalClientDraft | undefined, label: string) {
  if (selected !== newProposalClient) return { data, id: selected };
  const name = cleanValue(draft?.name ?? "");
  if (!draft || !name) throw new Error(`Informe o nome do ${label} para criar o cadastro.`);
  const document = normalizedDocument(draft.document);
  if (document && !((document.length === 14 && isValidCnpj(document)) || (document.length === 11 && isValidCpf(document))))
    throw new Error(`Confira o CPF/CNPJ do ${label}.`);
  const existing = data.clients.find((client) => document ? normalizedDocument(client.document) === document
    : proposalSearchKey(client.name) === proposalSearchKey(name));
  if (existing) {
    if (!existing.active) throw new Error(`${existing.name} já está cadastrado, mas inativo. Reative o cadastro em Clientes.`);
    return { data, id: existing.id };
  }
  const state = draft.state.trim().toUpperCase();
  const client = {
    id: makeId(), name, document: document.length === 14 ? formatCnpj(document) : document.length === 11 ? formatCpf(document) : "",
    phone: draft.phone.trim().slice(0, 100), email: draft.email.trim().toLowerCase(), address: proposalClientAddress(draft).slice(0, 1000),
    city: draft.city.trim().slice(0, 120), state: states.has(state) ? state : "", group: draft.group.trim(), active: true,
  };
  if (client.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client.email)) throw new Error(`Confira o e-mail do ${label}.`);
  return { data: { ...data, clients: [...data.clients, client] }, id: client.id };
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
  mode: ImportMode; company: string; rows: AssemblyRow[]; clientId: string; assemblyClientId?: string; quoteId: string; brand?: string; line?: string;
  newClients?: { service?: ProposalClientDraft; assembly?: ProposalClientDraft };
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
        id: makeId(), brandId, name: row.data.description, category: detectEquipmentCategory(row.data.description), line: input.line?.trim() ?? "", notes: "",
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
  const service = resolveProposalClient(data, input.clientId, input.newClients?.service, "cliente da prestação do serviço");
  const assembly = resolveProposalClient(service.data, input.assemblyClientId || service.id,
    input.newClients?.assembly, "cliente que receberá a montagem");
  data = assembly.data;
  const clientId = service.id;
  if (!data.clients.some((client) => client.id === clientId && client.active))
    throw new Error("Selecione o cliente da prestação do serviço (empresa emitente).");
  const assemblyClientId = assembly.id;
  if (!data.clients.some((client) => client.id === assemblyClientId && client.active))
    throw new Error("Selecione o cliente que receberá a montagem.");
  const date = localDay();
  const quote: Quote = {
    id: input.quoteId, code: nextDocumentCode(data, "ORC"), clientId, date, expires: shiftDay(date, 15),
    status: "Rascunho", items: [...items.values()], discount: 0, notes: "", orderId: "", salesOrderId: "",
    equipmentModels: [...selections.values()],
    ...(assemblyClientId !== clientId ? { assemblyClientId } : {}),
  };
  const services = data.services.some((service) => service.id === assemblyServiceId)
    ? data.services : [...data.services, { id: assemblyServiceId, name: "Montagem de equipamentos", price: 0 }];
  return validateDatabase({ ...data, services, quotes: [...data.quotes, quote] });
}
