import { proposalClientAddress } from "./assemblyImport";

export type ClientAddressParts = { street: string; number: string; complement: string; district: string; postalCode: string };

const cityState = /^([\p{L}][\p{L}\p{M}\s.'’-]*)\s+-\s+([A-Z]{2})$/iu;

/** Splits the stored "street, number · complement · district · city - UF · CEP" text into form fields. */
export function parseClientAddress(address: string): ClientAddressParts {
  const parts = address.split(" · ").map((part) => part.trim()).filter(Boolean);
  let postalCode = "";
  const cep = /^CEP\s+(\d{5})-?(\d{3})$/i.exec(parts.at(-1) ?? "");
  if (cep) { postalCode = cep[1] + cep[2]; parts.pop(); }
  if (parts.length > 1 && cityState.test(parts.at(-1)!)) parts.pop();
  const first = parts.shift() ?? "";
  const numbered = /^(.*\S)\s*,\s*((?:\d|s\/?n\b|km\b)[^,]*)$/i.exec(first);
  const district = parts.length ? parts.pop()! : "";
  return {
    street: numbered ? numbered[1] : first,
    number: numbered ? numbered[2].trim() : "",
    complement: parts.join(" · "),
    district,
    postalCode,
  };
}

export function formatClientAddress(parts: ClientAddressParts, city: string, state: string) {
  return proposalClientAddress({
    name: "", document: "", phone: "", email: "", group: "",
    address: parts.street, number: parts.number, complement: parts.complement, district: parts.district,
    postalCode: parts.postalCode, city, state,
  });
}
