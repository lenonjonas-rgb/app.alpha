import { describe, expect, it } from "vitest";
import { demoDatabase } from "./domain";
import { importSalesOrders, parseImportNumber, previewSalesOrderImport, refreshSalesOrderImport } from "./salesOrderImport";

const header = ["Número do pedido", "Data", "Cliente", "CPF/CNPJ", "Código", "Descrição", "Quantidade", "Valor unitário", "Frete"];

describe("importação de pedidos de venda", () => {
  it("agrupa linhas pelo número, cadastra o cliente novo e cria o pedido em aberto", () => {
    const data = demoDatabase();
    const product = data.products[0];
    const service = data.services[0];
    const preview = previewSalesOrderImport(data, [header,
      ["1001", "15/01/2027", "Cliente Importado Ltda", "11.222.333/0001-81", product.code, "", "2", "1.500,50", "30,00"],
      ["1001", "15/01/2027", "Cliente Importado Ltda", "11.222.333/0001-81", "", service.name, "1", "", ""],
      ["1002", "16/01/2027", data.clients[0].name, "", "XYZ-INEXISTENTE", "Item sem cadastro", "1", "10", ""],
    ]);
    expect(preview).toHaveLength(2);
    expect(preview[0]).toMatchObject({ date: "2027-01-15", newClient: true, errors: [] });
    expect(preview[1].errors.join(" ")).toContain("não encontrado");

    const { data: next, created } = importSalesOrders(data, preview);
    expect(created).toHaveLength(1);
    const order = next.salesOrders.find((item) => item.code === created[0])!;
    const client = next.clients.find((item) => item.id === order.clientId)!;
    expect(client.name).toBe("Cliente Importado Ltda");
    expect(order).toMatchObject({ status: "Em aberto", date: "2027-01-15", shippingCost: 3000 });
    expect(order.items.map((item) => [item.referenceId, item.quantity, item.price]))
      .toEqual([[product.id, 2, 150050], [service.id, 1, service.price]]);
    expect(refreshSalesOrderImport(next, preview)[0].errors.join(" ")).toContain("já foi importado");
  });

  it("recusa planilha sem cabeçalho reconhecido e lê números nos formatos brasileiro e internacional", () => {
    expect(() => previewSalesOrderImport(demoDatabase(), [["a", "b"], ["1", "2"]])).toThrow("Cabeçalho não encontrado");
    expect([parseImportNumber("1.234,56"), parseImportNumber("1234.56"), parseImportNumber("1.500"), parseImportNumber("R$ 9,90")])
      .toEqual([1234.56, 1234.56, 1500, 9.9]);
  });
});
