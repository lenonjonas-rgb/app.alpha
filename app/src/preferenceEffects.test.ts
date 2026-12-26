import { describe, expect, it } from "vitest";
import { demoDatabase, nextCode, nextDocumentCode } from "./domain";
import { documentMailto, documentWhatsapp } from "./documentMessages";
import { blankNfe } from "./outgoingInvoices";
import { blankNfse } from "./serviceInvoices";

describe("efeitos das Preferências (engrenagem)", () => {
  it("usa o próximo número como mínimo sem reaproveitar códigos existentes", () => {
    const data = demoDatabase();
    const highest = Math.max(...data.orders.map((order) => Number(order.code.replace("OS-", "")) || 0));
    expect(nextDocumentCode(data, "OS")).toBe(`OS-${String(highest + 1).padStart(4, "0")}`);
    data.settings.preferences = { "os.proximoNumero": "500", "vendas.proximoNumero": "1200", "propostas.proximoNumero": "1" };
    expect(nextDocumentCode(data, "OS")).toBe("OS-0500");
    expect(nextDocumentCode(data, "PV")).toBe("PV-1200");
    expect(nextDocumentCode(data, "ORC")).toBe(nextCode(data.quotes, "ORC"));
  });

  it("preenche frete, volumes, espécie e XML autorizado de novas NF-e", () => {
    const data = demoDatabase();
    expect(blankNfe(data).transport.freightBy).toBe("9");
    data.settings.preferences = { "nfe.fretePorConta": "1 - Destinatário (FOB)", "nfe.volumePadrao": "2", "nfe.especie": "Caixa", "nfe.xmlCnpj": "12.345.678/0001-90" };
    const nfe = blankNfe(data);
    expect(nfe.transport.freightBy).toBe("1");
    expect(nfe.transport.volumes).toMatchObject({ quantity: "2", species: "Caixa" });
    expect(nfe.xmlAuthorized).toEqual([{ name: "", document: "12.345.678/0001-90" }]);
  });

  it("preenche série, RPS, ISS, retenções e descrição de novas NFS-e", () => {
    const data = demoDatabase();
    data.settings.nfseTaxSets = [];
    data.settings.preferences = { "nfse.serie": "A", "nfse.proximoRps": "40", "nfse.aliquotaIss": "2,5", "nfse.issRetido": true,
      "nfse.reterInss": true, "nfse.reterPcc": true, "nfse.descricaoPadrao": "Manutenção preventiva" };
    const nfse = blankNfse(data);
    expect(nfse).toMatchObject({ rpsSeries: "A", rpsNumber: 40, service: { description: "Manutenção preventiva" } });
    expect(nfse.taxes).toMatchObject({ issRate: 2.5, retainIss: true, retainInss: true, retainFederal: true });
  });

  it("monta e-mail e WhatsApp dos documentos com os modelos salvos", () => {
    const data = demoDatabase();
    const client = { ...data.clients[0], email: "cliente@exemplo.com", phone: "(11) 98888-7777" };
    data.settings.preferences = { "os.email.assunto": "OS {numero}", "os.email.copia": "copia@exemplo.com",
      "os.email.mensagem": "Olá {cliente}, total {valor}.", "os.mensagemWhatsapp": "OS {numero} pronta" };
    const message = { kind: "os" as const, client, code: "OS-0007", date: "2026-03-02", amount: 15000 };
    const mail = new URL(documentMailto(data, message));
    expect(decodeURIComponent(mail.pathname)).toBe("cliente@exemplo.com");
    expect(mail.searchParams.get("subject")).toBe("OS OS-0007");
    expect(mail.searchParams.get("cc")).toBe("copia@exemplo.com");
    expect(mail.searchParams.get("body")).toBe(`Olá ${client.name}, total R$\u00a0150,00.`);
    expect(documentWhatsapp(data, message)).toBe(`https://wa.me/5511988887777?text=${encodeURIComponent("OS OS-0007 pronta")}`);
  });
});
