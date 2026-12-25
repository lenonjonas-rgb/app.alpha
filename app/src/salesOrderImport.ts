import { makeId, saveSalesOrderDraft } from "./domain";
import type { Database, SalesOrderItem } from "./domain";
import { parseProposalCsv } from "./proposalTables";

type Field = "number" | "date" | "client" | "document" | "email" | "phone" | "code" | "description" | "quantity" | "price"
  | "shipping" | "discount" | "notes";

// Cabeçalhos aceitos (sem acentos, minúsculos), compatíveis com a planilha de pedidos do Bling.
const headerAliases: Record<Field, string[]> = {
  number: ["numero do pedido", "numero pedido", "n do pedido", "no do pedido", "pedido", "numero"],
  date: ["data", "data do pedido", "data da venda"],
  client: ["cliente", "nome", "nome do cliente", "nome comprador", "comprador", "contato"],
  document: ["cpf/cnpj", "cnpj/cpf", "cpf", "cnpj", "documento", "cpf/cnpj comprador", "cpf/cnpj do cliente"],
  email: ["e-mail", "email", "e-mail comprador", "email comprador"],
  phone: ["telefone", "fone", "celular", "telefone comprador"],
  code: ["codigo", "codigo do produto", "cod. produto", "sku", "codigo produto"],
  description: ["descricao", "produto", "descricao do produto", "item", "servico"],
  quantity: ["quantidade", "qtd", "qtde", "quant."],
  price: ["valor unitario", "preco unitario", "valor unit.", "preco", "valor"],
  shipping: ["frete", "valor do frete"],
  discount: ["desconto", "valor do desconto", "desconto pedido"],
  notes: ["observacoes", "observacao", "obs"],
};

export const salesOrderImportTemplate = "\uFEFFNúmero do pedido;Data;Cliente;CPF/CNPJ;E-mail;Telefone;Código;Descrição;Quantidade;Valor unitário;Frete;Desconto;Observações\r\n"
  + "1001;15/01/2027;Cliente Exemplo Ltda;12.345.678/0001-90;compras@exemplo.com.br;(11) 99999-0000;PRD-001;Produto exemplo;2;150,00;30,00;0,00;Entregar no período da manhã\r\n"
  + "1001;15/01/2027;Cliente Exemplo Ltda;12.345.678/0001-90;;;;Serviço exemplo;1;80,00;;;\r\n";

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/º|°/g, "o")
  .trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
const digitsOf = (value: string) => value.replace(/\D/g, "");

function mapHeader(row: string[]) {
  const mapping: Partial<Record<Field, number>> = {};
  row.forEach((cell, index) => {
    const header = normalize(cell);
    for (const [field, aliases] of Object.entries(headerAliases) as [Field, string[]][])
      if (mapping[field] === undefined && aliases.includes(header)) { mapping[field] = index; break; }
  });
  return mapping;
}

export function parseImportNumber(value: string): number {
  const clean = value.replace(/[R$\s]/g, "");
  if (!clean) return 0;
  const normalized = clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".")
    : /^-?\d{1,3}(\.\d{3})+$/.test(clean) ? clean.replace(/\./g, "") : clean;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : Number.NaN;
}

export function parseImportDate(value: string): string {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(text);
  const day = iso ? `${iso[1]}-${iso[2]}-${iso[3]}`
    : br ? `${br[3].length === 2 ? `20${br[3]}` : br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}` : "";
  return day && !Number.isNaN(new Date(`${day}T12:00:00`).getTime()) && new Date(`${day}T12:00:00`).toISOString().startsWith(day) ? day : "";
}

export type ImportedOrderLine = { row: number; code: string; description: string; quantity: number; price: number;
  kind?: SalesOrderItem["kind"]; referenceId?: string; name?: string };
export type ImportedOrder = {
  number: string; date: string; client: string; document: string; email: string; phone: string;
  shipping: number; discount: number; notes: string; lines: ImportedOrderLine[];
  clientId?: string; newClient: boolean; errors: string[];
};

/** Agrupa as linhas da planilha por número do pedido e confere clientes e itens com os cadastros. */
export function previewSalesOrderImport(data: Database, rows: string[][]): ImportedOrder[] {
  const headerIndex = rows.findIndex((row) => {
    const mapping = mapHeader(row);
    return mapping.quantity !== undefined && (mapping.code !== undefined || mapping.description !== undefined);
  });
  if (headerIndex < 0)
    throw new Error("Cabeçalho não encontrado. Use o modelo: Número do pedido, Data, Cliente, CPF/CNPJ, Código, Descrição, Quantidade e Valor unitário.");
  const mapping = mapHeader(rows[headerIndex]);
  const cell = (row: string[], field: Field) => mapping[field] === undefined ? "" : (row[mapping[field]!] ?? "").trim();
  const orders = new Map<string, ImportedOrder>();
  rows.slice(headerIndex + 1).forEach((row, offset) => {
    if (row.every((value) => !value.trim())) return;
    const rowNumber = headerIndex + offset + 2;
    const key = cell(row, "number") || cell(row, "document") || cell(row, "client") || `linha-${rowNumber}`;
    let order = orders.get(key);
    if (!order) {
      order = { number: cell(row, "number"), date: cell(row, "date"), client: cell(row, "client"), document: cell(row, "document"),
        email: cell(row, "email"), phone: cell(row, "phone"), shipping: parseImportNumber(cell(row, "shipping")),
        discount: parseImportNumber(cell(row, "discount")), notes: cell(row, "notes"), lines: [], newClient: false, errors: [] };
      orders.set(key, order);
    }
    order.lines.push({ row: rowNumber, code: cell(row, "code"), description: cell(row, "description"),
      quantity: parseImportNumber(cell(row, "quantity") || "1"), price: parseImportNumber(cell(row, "price")) });
  });
  if (!orders.size) throw new Error("A planilha não possui pedidos abaixo do cabeçalho.");
  return [...orders.values()].map((order) => resolveOrder(data, order));
}

function resolveOrder(data: Database, order: ImportedOrder): ImportedOrder {
  const errors: string[] = [];
  const label = order.number ? `Pedido ${order.number}` : "Pedido";
  const date = order.date ? parseImportDate(order.date) : new Date().toISOString().slice(0, 10);
  if (!date) errors.push(`${label}: data "${order.date}" inválida (use dd/mm/aaaa).`);
  const document = digitsOf(order.document);
  const client = (document ? data.clients.find((item) => digitsOf(item.document) === document) : undefined)
    ?? (order.client ? data.clients.find((item) => normalize(item.name) === normalize(order.client)) : undefined);
  if (!client && !order.client) errors.push(`${label}: informe o nome do cliente.`);
  if (document && ![11, 14].includes(document.length)) errors.push(`${label}: CPF/CNPJ "${order.document}" inválido.`);
  if (Number.isNaN(order.shipping) || order.shipping < 0) errors.push(`${label}: frete inválido.`);
  if (Number.isNaN(order.discount) || order.discount < 0) errors.push(`${label}: desconto inválido.`);
  const marker = importMarker(order.number);
  if (order.number && client && data.salesOrders.some((item) => item.clientId === client.id && item.internalNotes.includes(marker)))
    errors.push(`${label} já foi importado para este cliente.`);
  const lines = order.lines.map((line) => {
    const code = normalize(line.code);
    const name = normalize(line.description);
    const product = (code ? data.products.find((item) => normalize(item.code) === code) : undefined)
      ?? (name ? data.products.find((item) => normalize(item.name) === name) : undefined);
    const service = !product && name ? data.services.find((item) => normalize(item.name) === name) : undefined;
    if (!product && !service)
      errors.push(`Linha ${line.row}: ${line.code || line.description || "item"} não encontrado nos produtos ou serviços cadastrados.`);
    if (!(line.quantity > 0)) errors.push(`Linha ${line.row}: quantidade inválida.`);
    if (Number.isNaN(line.price) || line.price < 0) errors.push(`Linha ${line.row}: valor unitário inválido.`);
    const reference = product ?? service;
    return { ...line, kind: product ? "produto" as const : service ? "servico" as const : undefined, referenceId: reference?.id, name: reference?.name,
      price: line.price || (!Number.isNaN(line.price) && reference ? reference.price / 100 : line.price) };
  });
  return { ...order, date: date || order.date, lines, clientId: client ? client.id : undefined, newClient: !client, errors };
}

/** Confere a prévia novamente com a base atual antes de gravar (evita duplicar pedidos ou clientes). */
export const refreshSalesOrderImport = (data: Database, orders: ImportedOrder[]) => orders.map((order) => resolveOrder(data, order));

const importMarker = (number: string) => `Pedido importado nº ${number}`;
const cents = (value: number) => Math.round(value * 100);

/** Cria os pedidos válidos da prévia em "Em aberto", cadastrando os clientes que ainda não existem. */
export function importSalesOrders(data: Database, orders: ImportedOrder[]): { data: Database; created: string[] } {
  let next = data;
  const created: string[] = [];
  for (const order of orders.filter((item) => !item.errors.length)) {
    let clientId = order.clientId;
    if (!clientId) {
      const document = digitsOf(order.document);
      const existing = (document ? next.clients.find((item) => digitsOf(item.document) === document) : undefined)
        ?? next.clients.find((item) => normalize(item.name) === normalize(order.client));
      if (existing) clientId = existing.id;
      else {
        clientId = makeId();
        next = { ...next, clients: [...next.clients, { id: clientId, name: order.client, document: order.document, phone: order.phone,
          email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.email) ? order.email : "", address: "", group: "", active: true }] };
      }
    }
    next = saveSalesOrderDraft(next, {
      clientId, date: order.date, expectedOn: "", quoteId: "", serviceOrderId: "",
      stockLocationId: next.inventory!.defaultLocationId, seller: "", paymentTerms: "",
      shippingCost: cents(order.shipping), otherExpenses: 0, discount: cents(order.discount),
      notes: order.notes, internalNotes: order.number ? importMarker(order.number) : "Pedido importado por planilha",
      items: order.lines.map((line) => ({ id: makeId(), kind: line.kind!, referenceId: line.referenceId!, name: line.name!,
        quantity: line.quantity, price: cents(line.price), discountPercent: 0 })),
    });
    created.push(next.salesOrders.at(-1)!.code);
  }
  return { data: next, created };
}

export async function readSalesOrderSheet(file: File): Promise<string[][]> {
  if (file.size === 0 || file.size > 10 * 1024 * 1024) throw new Error("O arquivo deve ter entre 1 byte e 10 MB.");
  if (/\.csv$/i.test(file.name) || /\.txt$/i.test(file.name)) {
    const bytes = await file.arrayBuffer();
    const utf8 = new TextDecoder().decode(bytes);
    return parseProposalCsv(utf8.includes("\uFFFD") ? new TextDecoder("windows-1252").decode(bytes) : utf8);
  }
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsx } = await import("read-excel-file/browser");
    const [first] = await readXlsx(file);
    return (first?.data ?? []).map((row) => row.map((cell) => cell === null ? ""
      : cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell)));
  }
  throw new Error("Use uma planilha CSV ou XLSX.");
}
