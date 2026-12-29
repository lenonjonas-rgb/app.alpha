import { describe, expect, it } from "vitest";
import { formatClientAddress, parseClientAddress } from "./clientAddress";

describe("endereço do cliente em campos separados", () => {
  it("separa e remonta o texto padrão sem alterar mapa/deslocamento", () => {
    const stored = "Rua Felipe Schmidt, 123 · Sala 4 · Centro · Florianópolis - SC · CEP 88010-000";
    const parts = parseClientAddress(stored);
    expect(parts).toEqual({ street: "Rua Felipe Schmidt", number: "123", complement: "Sala 4", district: "Centro", postalCode: "88010000" });
    expect(formatClientAddress(parts, "Florianópolis", "SC")).toBe(stored);
  });
  it("mantém endereços livres antigos no logradouro", () => {
    expect(parseClientAddress("Avenida Central")).toMatchObject({ street: "Avenida Central", number: "" });
    expect(parseClientAddress("Rodovia BR-101, S/N · Barreiros")).toMatchObject({ street: "Rodovia BR-101", number: "S/N", district: "Barreiros" });
  });
  it("monta o endereço com número em campo próprio", () => {
    expect(formatClientAddress({ street: "Rua A", number: "10", complement: "", district: "Centro", postalCode: "88010000" }, "Biguaçu", "SC"))
      .toBe("Rua A, 10 · Centro · Biguaçu - SC · CEP 88010-000");
  });
});
