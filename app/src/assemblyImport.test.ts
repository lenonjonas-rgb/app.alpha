import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { convertQuote, changeQuoteStatus, demoDatabase, getOrderDetails, mergeAssemblySelections, orderServiceAddress, splitAssemblySelections, total, validateDatabase } from "./domain";
import { EquipmentBrandCatalog } from "./EquipmentBrandCatalog";
import { saveCatalogEquipment } from "./equipmentCatalogData";
import { applyCnpjRegistration, detectProposalIssuer, detectProposalRecipient, emptyProposalClient, extractProposalParty, issuerClientDraft, newCatalogRows, newProposalClient, proposalClientAddress, proposalIssuers, saveAssemblyImport, serviceClientForIssuer } from "./assemblyImport";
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

  it("limita clientes emitentes ativos à categoria Revendedor", () => {
    const data = base();
    data.clients[0] = { ...data.clients[0], group: " Revendedor " };
    data.clients[1] = { ...data.clients[1], group: "Revendedor", active: false };
    const issuers = proposalIssuers(data);
    expect(issuers.map((item) => item.value)).toEqual([company, `client:${data.clients[0].id}`]);
    expect(() => saveAssemblyImport(data, {
      mode: "catalog", company: `client:${data.clients[1].id}`, rows: [row], clientId: "", quoteId: "", brand: "Marca",
    })).toThrow("empresa emitente");
  });

  it("ignora equipamentos cadastrados e deixa somente códigos novos para precificar", () => {
    const data = base();
    data.clients[0] = { ...data.clients[0], group: "Revendedor" };
    const input = { mode: "catalog" as const, company, rows: [row], clientId: "", quoteId: "", brand: "Fábrica Padrão" };
    expect(() => saveAssemblyImport(data, { ...input, rows: [{ ...row, price: "" }] })).toThrow("preço unitário");
    expect(() => saveAssemblyImport(data, { ...input, brand: " " })).toThrow("marca");
    const saved = saveAssemblyImport(data, input);
    const existing = { ...row, code: "0ab-1", description: "", quantity: "inválida", price: "" };
    expect(newCatalogRows(saved, company, [existing, row])).toEqual([]);
    const unchanged = saveAssemblyImport(saved, { ...input, rows: [existing] });
    expect(unchanged.equipmentModels).toEqual(saved.equipmentModels);

    const newRows = [{ ...row, code: "NEW-2", quantity: "" }, { ...row, code: "new-2", quantity: "inválida" }];
    expect(newCatalogRows(data, company, newRows)).toEqual([newRows[0]]);
    const added = saveAssemblyImport(data, { ...input, rows: newRows });
    expect(added.equipmentModels).toHaveLength(1);
    expect(added.equipmentModels[0]).toMatchObject({ code: "NEW-2", name: "Esteira", supplier: company, assemblyPrice: 12550, category: "Cardio" });
    expect(added.equipmentBrands.map((item) => item.name)).toEqual(["Fábrica Padrão"]);

    const other = saveAssemblyImport(unchanged, { ...input, company: `client:${data.clients[0].id}` });
    expect(other.equipmentModels).toHaveLength(2);
    expect(other.equipmentBrands).toHaveLength(1);
  });

  it("cadastro manual e importado usam o mesmo registro e não duplicam código do fornecedor", () => {
    const data = base();
    const manual = saveCatalogEquipment(data, {
      id: "manual", brandId: "", name: "Esteira manual", category: "Cardio", notes: "", archived: false,
      code: "0ab-1", supplier: company, assemblyPrice: 9000,
    }, "Movement");
    const imported = saveAssemblyImport(manual, { mode: "catalog", company, rows: [row, { ...row, code: "B-2" }], clientId: "", quoteId: "", brand: "movement" });
    expect(imported.equipmentModels.map((item) => item.code)).toEqual(["0ab-1", "B-2"]);
    expect(imported.equipmentBrands).toHaveLength(1);
    expect(() => saveCatalogEquipment(imported, { ...imported.equipmentModels[1], id: "copy" }, "Outra")).toThrow("mesmo fornecedor");
  });

  it("migra o catálogo antigo de fornecedores para o cadastro único de equipamentos", () => {
    const legacy = { ...base(), supplierEquipment: [{ id: "old", company, code: "A601", description: "Power Squat", assemblyPrice: 10000 }] };
    const migrated = validateDatabase(JSON.parse(JSON.stringify(legacy)));
    expect(migrated.supplierEquipment).toEqual([]);
    expect(migrated.equipmentModels.at(-1)).toMatchObject({ id: "old", code: "A601", name: "Power Squat", supplier: company, assemblyPrice: 10000 });
    expect(migrated.equipmentBrands.find((item) => item.id === migrated.equipmentModels.at(-1)!.brandId)?.name).toBe("Fábrica Padrão");
    expect(validateDatabase(JSON.parse(JSON.stringify(migrated)))).toEqual(migrated);
  });

  it("cria apenas o orçamento de serviços e vincula os equipamentos ao cliente somente após aprovação", () => {
    const data = base(), clientId = data.clients[0].id;
    const catalog = saveAssemblyImport(data, { mode: "catalog", company, rows: [row], clientId, quoteId: "", brand: "Fábrica Padrão" });
    const input = { mode: "quote" as const, company, clientId, quoteId: "assembly-quote", rows: [
      { ...row, price: "999" }, { ...row, quantity: "3" },
    ] };
    expect(() => saveAssemblyImport(data, input)).toThrow("não cadastrado");
    const drafted = saveAssemblyImport(catalog, input);
    const quote = drafted.quotes.at(-1)!;
    expect(quote).toMatchObject({ status: "Rascunho", clientId, orderId: "" });
    expect(quote.items).toMatchObject([{ kind: "servico", quantity: 5, price: 12550 }]);
    expect(quote.equipmentModels).toMatchObject([{ name: "Esteira", quantity: 5, purpose: "Montagem" }]);
    expect(total(quote)).toBe(62750);
    expect(drafted.orders).toEqual(data.orders);
    expect(drafted.equipment).toEqual(data.equipment);
    expect(() => convertQuote(drafted, quote.id)).toThrow("Aprove");
    const refused = changeQuoteStatus(drafted, quote.id, "Recusado", { userId: "owner", name: "Gestor" });
    expect(refused.equipment).toEqual(data.equipment);
    const approved = changeQuoteStatus(drafted, quote.id, "Aprovado", { userId: "owner", name: "Gestor" });
    const units = approved.equipment.slice(data.equipment.length);
    expect(units).toHaveLength(5);
    expect(units.every((unit) => unit.clientId === clientId && unit.name === "Esteira" && unit.model?.modelId === catalog.equipmentModels.at(-1)!.id)).toBe(true);
    expect(new Set(units.map((unit) => unit.assetCode)).size).toBe(5);
    const installed = convertQuote(approved, quote.id);
    expect(installed.orders.at(-1)).toMatchObject({ clientId, type: "Instalacao", notes: expect.stringContaining("5 x Montagem") });
    expect(getOrderDetails(installed.orders.at(-1)!).equipmentModels).toEqual([]);
    expect(installed.equipment).toEqual(approved.equipment);
    expect(() => convertQuote(installed, quote.id)).toThrow("ja possui");
  });

  it("separa o emitente (cliente do serviço) do cliente que recebe a montagem até a OS", () => {
    const data = base();
    data.clients[0] = { ...data.clients[0], name: "Revenda Fitness", document: "11222333000181", group: "Revendedor" };
    data.clients[1] = { ...data.clients[1], name: "Academia Dallas", document: "", address: "Rua Dallas, 10 - Campinas" };
    const [issuer, site] = data.clients;
    expect(serviceClientForIssuer(data, company)).toBe(issuer.id);
    expect(serviceClientForIssuer(data, `client:${issuer.id}`)).toBe(issuer.id);
    const text = "Revenda Fitness CNPJ 11.222.333/0001-81\nCliente: Academia Dallas\nItens";
    expect(detectProposalRecipient(data, text, issuer.id)).toBe(site.id);
    expect(detectProposalRecipient(data, "Revenda Fitness\nItens", issuer.id)).toBe("");

    const catalog = saveAssemblyImport(data, { mode: "catalog", company, rows: [row], clientId: "", quoteId: "", brand: "Fábrica Padrão" });
    expect(() => saveAssemblyImport(catalog, { mode: "quote", company, rows: [row], clientId: "", assemblyClientId: site.id, quoteId: "q" }))
      .toThrow("prestação do serviço");
    const drafted = saveAssemblyImport(catalog, { mode: "quote", company, rows: [row], clientId: issuer.id, assemblyClientId: site.id, quoteId: "q" });
    expect(drafted.quotes.at(-1)).toMatchObject({ clientId: issuer.id, assemblyClientId: site.id });
    const approved = changeQuoteStatus(drafted, "q", "Aprovado", { userId: "owner", name: "Gestor" });
    expect(approved.equipment.slice(data.equipment.length).every((unit) => unit.clientId === site.id)).toBe(true);
    const order = convertQuote(approved, "q").orders.at(-1)!;
    expect(order.clientId).toBe(issuer.id);
    expect(order.details?.assemblySite).toEqual({ clientId: site.id, name: "Academia Dallas", address: "Rua Dallas, 10 - Campinas" });
    expect(orderServiceAddress(order, issuer)).toBe("Rua Dallas, 10 - Campinas");
  });

  it("cria os clientes que faltam com os dados lidos da proposta, sem duplicar cadastros", () => {
    const text = [
      "Fábrica Padrão LTDA - CNPJ 11.222.333/0001-81", "Fone (48) 3333-4444",
      "Cliente: Academia Nova Forma", "CNPJ: 11.444.777/0001-61", "Endereço: Rua das Flores, 100 - Centro",
      "Florianópolis - SC CEP 88010-000", "E-mail: contato@novaforma.com.br", "Código Descrição Qtd.",
    ].join("\n");
    expect(extractProposalParty(text, "recipient")).toMatchObject({
      name: "Academia Nova Forma", document: "11.444.777/0001-61", email: "contato@novaforma.com.br",
      address: "Rua das Flores, 100 - Centro", postalCode: "88010-000", city: "Florianópolis", state: "SC",
    });
    const registration = {
      cnpj: "11444777000161", legalName: "Nova Forma Academia LTDA", tradeName: "Nova Forma", registrationStatus: "Ativa", openingDate: "",
      address: "", phone: "(48) 3222-1111", email: "", raw: {},
      addressDetails: { street: "Avenida Beira-Mar", number: "500", complement: "", district: "Centro", postalCode: "88015-700", municipality: "", city: "Florianópolis", state: "SC" },
    };
    const typed = { ...emptyProposalClient(), document: "11.444.777/0001-61", number: "1200", complement: "Loja 2" };
    const filled = applyCnpjRegistration(typed, registration);
    expect(filled).toMatchObject({ name: "Nova Forma", phone: "(48) 3222-1111", address: "Avenida Beira-Mar", number: "1200", complement: "Loja 2", district: "Centro" });
    expect(proposalClientAddress(filled)).toBe("Avenida Beira-Mar, 1200 · Loja 2 · Centro · Florianópolis - SC · CEP 88015-700");
    const data = base();
    const service = issuerClientDraft(data, company, text);
    expect(service).toMatchObject({ name: "Fábrica Padrão", document: "11.222.333/0001-81", phone: "(48) 3333-4444", group: "Revendedor" });
    const catalog = saveAssemblyImport(data, { mode: "catalog", company, rows: [row], clientId: "", quoteId: "", brand: "Fábrica Padrão" });
    const input = { mode: "quote" as const, company, rows: [row], quoteId: "q", clientId: newProposalClient, assemblyClientId: newProposalClient,
      newClients: { service, assembly: extractProposalParty(text, "recipient") } };
    const saved = saveAssemblyImport(catalog, input);
    const created = saved.clients.slice(catalog.clients.length);
    expect(created.map((client) => client.name)).toEqual(["Fábrica Padrão", "Academia Nova Forma"]);
    expect(saved.quotes.at(-1)).toMatchObject({ clientId: created[0].id, assemblyClientId: created[1].id });
    const again = saveAssemblyImport(saved, { ...input, quoteId: "q2" });
    expect(again.clients).toHaveLength(saved.clients.length);
    expect(() => saveAssemblyImport(catalog, { ...input, newClients: { ...input.newClients, assembly: { ...input.newClients.assembly, document: "11.444.777/0001-00" } } }))
      .toThrow("CPF/CNPJ");
  });

  it("oculta no editor os modelos já lançados como montagem e acompanha a quantidade do item", () => {
    const data = base();
    const catalog = saveAssemblyImport(data, { mode: "catalog", company, rows: [row], clientId: "", quoteId: "", brand: "Fábrica Padrão" });
    const quote = saveAssemblyImport(catalog, { mode: "quote", company, rows: [row], clientId: data.clients[0].id, quoteId: "q" }).quotes.at(-1)!;
    const manual = { ...quote.equipmentModels[0], name: "Outro modelo", purpose: "Manutenção" as const };
    const { visible, hidden } = splitAssemblySelections(quote.items, [...quote.equipmentModels, manual]);
    expect(visible).toEqual([manual]);
    expect(hidden).toEqual(quote.equipmentModels);
    expect(mergeAssemblySelections([{ ...quote.items[0], quantity: 7 }], visible, hidden))
      .toEqual([manual, { ...hidden[0], quantity: 7 }]);
    expect(mergeAssemblySelections([], visible, hidden)).toEqual([manual]);
  });

  it("lista cadastros manuais e importados na mesma tabela, mesmo com fornecedor inativo", () => {
    const data = base();
    const manual = saveCatalogEquipment(data, {
      id: "manual", brandId: "", name: "Bicicleta manual", category: "", notes: "", archived: false,
    }, "Movement");
    const catalog = saveAssemblyImport(manual, { mode: "catalog", company, rows: [row], clientId: "", quoteId: "", brand: "Fábrica Padrão" });
    catalog.finance.purchasing!.suppliers[0].active = false;
    const html = renderToStaticMarkup(createElement(EquipmentBrandCatalog, { data: catalog, commit: () => {} }));
    expect(html).toContain("Bicicleta manual");
    expect(html).toContain("0AB-1");
    expect(html).toContain("Fábrica Padrão");
    expect(html).toContain("125,50");
    expect(html).not.toContain("Unidades vinculadas");
  });
});
