import { currency, displayDate } from "./domain";
import type { Client, Database } from "./domain";
import { fillTemplate, preferenceText } from "./preferences";

export type DocumentKind = "vendas" | "propostas" | "os";

const names: Record<DocumentKind, string> = { vendas: "pedido de venda", propostas: "proposta comercial", os: "ordem de serviço" };

export type DocumentMessage = { kind: DocumentKind; client?: Client; code: string; date: string; amount: number };

const defaultMessage = "Olá {cliente}, segue o {documento} {numero} de {data}, no valor de {valor}. Qualquer dúvida estamos à disposição. {empresa}";

/** Variáveis aceitas nos modelos: {cliente} {documento} {numero} {data} {valor} {empresa}. */
export function documentMessage(data: Database, message: DocumentMessage, template = "") {
  return fillTemplate(template.trim() || defaultMessage, {
    cliente: message.client?.name ?? "", documento: names[message.kind], numero: message.code,
    data: displayDate(message.date), valor: currency(message.amount), empresa: data.settings.company,
  });
}

/** E-mail com assunto, cópia, resposta e mensagem das Preferências de cada documento (abre o cliente de e-mail). */
export function documentMailto(data: Database, message: DocumentMessage) {
  const prefs = data.settings.preferences;
  const prefix = `${message.kind}.email`;
  const subject = documentMessage(data, message, preferenceText(prefs, `${prefix}.assunto`) ||
    `${names[message.kind][0].toUpperCase()}${names[message.kind].slice(1)} {numero} - {empresa}`);
  const cc = preferenceText(prefs, `${prefix}.copia`).trim();
  const replyTo = preferenceText(prefs, `${prefix}.resposta`).trim();
  const params = new URLSearchParams({ subject, body: documentMessage(data, message, preferenceText(prefs, `${prefix}.mensagem`)),
    ...(cc ? { cc } : {}), ...(replyTo ? { "reply-to": replyTo } : {}) });
  return `mailto:${encodeURIComponent(message.client?.email ?? "")}?${params.toString().replace(/\+/g, "%20")}`;
}

export function documentWhatsapp(data: Database, message: DocumentMessage) {
  const template = message.kind === "os" ? preferenceText(data.settings.preferences, "os.mensagemWhatsapp") : "";
  let phone = (message.client?.phone ?? "").replace(/\D/g, "");
  if (phone && phone.length <= 11) phone = `55${phone}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(documentMessage(data, message, template))}`;
}
