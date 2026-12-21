import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { convertQuote, changeQuoteStatus, demoDatabase, total, validateDatabase } from "./domain";
import { AssemblyImportPanel } from "./AssemblyImportPanel";
import { detectProposalIssuer, newCatalogRows, saveAssemblyImport } from "./assemblyImport";
import { mappedRows, parseProposalCsv, readPositionedProposal, tableDefaults } from "./proposalTables";

const company = "supplier:factory";
const row = { code: " 0AB-1 ", description: "Esteira", quantity: "2", price: "125,50" };
const supplier = { id: "factory", name: "Fábrica Padrão", document: "11222333000181", phone: "", email: "", address: "", active: true };
function base() {
  const data = demoDatabase();
  return validateDatabase({ ...data, finance: { ...data.finance, purchasing: { suppliers: [supplier], orders: [] } } });
}

describe("importação de propostas de montagem", () => {
  it("preserva códigos de planilha e lida com aspas, células multilinha e quantidade mapeada", () => {
    const cells = parseProposalCsv('\uFEFFFornecedor: Fábrica Padrão\r\nQtd.;Descrição;Código\r\n2;"Esteira; modelo ""X""\ncom painel";0007\r\n');
    const { mapping, start } = tableDefaults(cells);
    expect(mappedRows({ cells, label: "Proposta" }, mapping, start)).toEqual([
      { code: "0007", description: 'Esteira; modelo "X"\ncom painel', quantity: "2" },
    ]);
  });

  it("reúne descrições quebradas e lê páginas de continuação usando o mesmo cabeçalho", () => {
    const cells = (y: number, values: [number, string][]) => values.map(([x, text]) => ({ x, y, text }));
    const first = readPositionedProposal([
      ...cells(10, [[30, "ITEM"], [57, "CÓDIGO"], [125, "NOME"], [254, "IMAGEM"], [350, "UND."], [409, "QTD."]]),
      ...cells(45, [[125, "Esteira horizontal"]]),
      ...cells(50, [[30, "1"], [57, "00177"], [350, "UN"], [425, "2"]]),
      ...cells(55, [[125, "com painel"]]),
    ]);
    expect(first.rows).toEqual([{ code: "00177", description: "Esteira horizontal com painel", quantity: "2" }]);
    expect(readPositionedProposal([
      ...cells(40, [[30, "2"], [57, "A432"], [125, "Bike magnética"], [350, "UN"], [425, "1"]]),
    ], 3, first.layout).rows).toEqual([{ code: "A432", description: "Bike magnética", quantity: "1" }]);
  });

  it("mantém na prévia equipamentos cuja quantidade o OCR precisa que o usuário corrija", () => {
    const result = readPositionedProposal([
      { x: 10, y: 10, text: "Código" }, { x: 80, y: 10, text: "Descrição" }, { x: 200, y: 10, text: "Quantidade" },
      { x: 10, y: 30, text: "SCAN-321" }, { x: 80, y: 30, text: "Esteira" }, { x: 200, y: 30, text: "Ss" },
    ], 3, undefined, true);
    expect(result.rows).toEqual([{ code: "SCAN-321", description: "Esteira", quantity: "" }]);
  });

  it("sugere o emitente pela identificação cadastral e não usa o destinatário", () => {
    expect(detectProposalIssuer(base(), "Fornecedor: 11.222.333/0001-81\nCliente: Outro")).toBe(company);
    expect(detectProposalIssuer(base(), "Proposta\nCliente: Fábrica Padrão")).toBe("");
  });

  it("ignora equipamentos cadastrados e deixa somente códigos novos para precificar", () => {
    const data = base();
    const input = { mode: "catalog" as const, company, rows: [row], clientId: "", quoteId: "" };
    expect(() => saveAssemblyImport(data, { ...input, rows: [{ ...row, price: "" }] })).toThrow("preço unitário");
    const saved = saveAssemblyImport(data, input);
    const existing = { ...row, code: "0ab-1", description: "", quantity: "inválida", price: "" };
    expect(newCatalogRows(saved, company, [existing, row])).toEqual([]);
    const unchanged = saveAssemblyImport(saved, { ...input, rows: [existing] });
    expect(unchanged.supplierEquipment).toEqual(saved.supplierEquipment);

    const newRows = [{ ...row, code: "NEW-2", quantity: "" }, { ...row, code: "new-2", quantity: "inválida" }];
    expect(newCatalogRows(data, company, newRows)).toEqual([newRows[0]]);
    const added = saveAssemblyImport(data, { ...input, rows: newRows });
    expect(added.supplierEquipment).toHaveLength(1);
    expect(added.supplierEquipment[0]).toMatchObject({ code: "NEW-2", assemblyPrice: 12550 });

    const other = saveAssemblyImport(unchanged, { ...input, company: `client:${data.clients[0].id}` });
    expect(other.supplierEquipment).toHaveLength(2);
  });

  it("cria apenas o orçamento de serviços e converte em instalação somente após aprovação", () => {
    const data = base(), clientId = data.clients[0].id;
    const catalog = saveAssemblyImport(data, { mode: "catalog", company, rows: [row], clientId, quoteId: "" });
    const input = { mode: "quote" as const, company, clientId, quoteId: "assembly-quote", rows: [
      { ...row, price: "999" }, { ...row, quantity: "3" },
    ] };
    expect(() => saveAssemblyImport(data, input)).toThrow("não cadastrado");
    const drafted = saveAssemblyImport(catalog, input);
    const quote = drafted.quotes.at(-1)!;
    expect(quote).toMatchObject({ status: "Rascunho", clientId, orderId: "" });
    expect(quote.items).toMatchObject([{ kind: "servico", quantity: 5, price: 12550 }]);
    expect(total(quote)).toBe(62750);
    expect(drafted.orders).toEqual(data.orders);
    expect(() => convertQuote(drafted, quote.id)).toThrow("Aprove");
    const approved = changeQuoteStatus(drafted, quote.id, "Aprovado", { userId: "owner", name: "Gestor" });
    const installed = convertQuote(approved, quote.id);
    expect(installed.orders.at(-1)).toMatchObject({ clientId, type: "Instalacao", notes: expect.stringContaining("5 x Montagem") });
    expect(() => convertQuote(installed, quote.id)).toThrow("ja possui");
  });

  it("lista os equipamentos cadastrados com seus emitentes, mesmo quando um emitente está inativo", () => {
    const data = base();
    const client = data.clients[0];
    const input = { mode: "catalog" as const, company, rows: [row], clientId: "", quoteId: "" };
    const catalog = saveAssemblyImport(saveAssemblyImport(data, input), {
      ...input, company: `client:${client.id}`, rows: [{ ...row, code: "M-02", description: "Bicicleta" }],
    });
    catalog.finance.purchasing!.suppliers[0].active = false;
    const html = renderToStaticMarkup(createElement(AssemblyImportPanel, { data: catalog, mode: "catalog", commit: () => {} }));
    expect(html).toContain("Fábrica Padrão (Fornecedor)");
    expect(html).toContain("0AB-1");
    expect(html).toContain(`${client.name} (Cliente)`);
    expect(html).toContain("Bicicleta");
    expect(html).toContain("125,50");
  });
});
