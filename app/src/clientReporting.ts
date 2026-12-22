import type { Client } from "./domain";

const missingCity = "Sem cidade informada";
const missingGroup = "Sem categoria informada";
const normalize = (value: string) => value.trim().replace(/\s+/g, " ")
  .normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

export function clientMunicipality(client?: Pick<Client, "address" | "city" | "state">) {
  if (!client) return { city: "", state: "" };
  if (client.city !== undefined || client.state !== undefined)
    return { city: client.city ?? "", state: client.state ?? "" };
  const parts = client.address.split(" · ");
  if (parts.length < 2) return { city: "", state: "" };
  if (/^CEP\s+[\d.-]+$/i.test(parts.at(-1) ?? "")) parts.pop();
  const match = /^([\p{L}][\p{L}\p{M}\s.'’-]*)\s+-\s+([A-Z]{2})$/iu.exec(parts.at(-1)?.trim() ?? "");
  return { city: match?.[1].trim() ?? "", state: match?.[2].toUpperCase() ?? "" };
}

export const clientReportGroups = ["Cidade", "Categoria", "Situação"] as const;
export type ClientReportGroup = (typeof clientReportGroups)[number];
export const defaultClientReportFilters = () => ({ city: "", group: "", status: "" });

function cityLabel(client: Client) {
  const { city, state } = clientMunicipality(client);
  return city.trim() ? [city.trim(), state].filter(Boolean).join(" - ") : missingCity;
}

function categoryLabel(client: Client) {
  return client.group.trim() || missingGroup;
}

export function clientReportOptions(clients: Client[], field: "Cidade" | "Categoria") {
  const labels = new Map<string, string>();
  for (const client of clients) {
    const label = field === "Cidade" ? cityLabel(client) : categoryLabel(client);
    const key = normalize(label);
    if (!labels.has(key)) labels.set(key, label);
  }
  return Array.from(labels, ([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

export function matchesClientCategory(client: Client, group: string) {
  return !group || normalize(categoryLabel(client)) === group;
}

export function summarizeClients(clients: Client[], filters: ReturnType<typeof defaultClientReportFilters>, groupBy: ClientReportGroup) {
  const rows = new Map<string, { label: string; total: number; active: number; inactive: number }>();
  const totals = { total: 0, active: 0, inactive: 0 };
  for (const client of clients) {
    const city = cityLabel(client);
    const status = client.active ? "Ativo" : "Inativo";
    if ((filters.city && normalize(city) !== filters.city) || !matchesClientCategory(client, filters.group) ||
      (filters.status && status !== filters.status)) continue;
    const label = groupBy === "Cidade" ? city : groupBy === "Categoria" ? categoryLabel(client) : status;
    const key = normalize(label);
    const row = rows.get(key) ?? { label, total: 0, active: 0, inactive: 0 };
    const bucket = client.active ? "active" : "inactive";
    row[bucket]++;
    row.total++;
    totals[bucket]++;
    totals.total++;
    rows.set(key, row);
  }
  return { ...totals, rows: [...rows.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR")) };
}
