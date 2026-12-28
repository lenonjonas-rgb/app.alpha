import QRCode from "qrcode";
import type { Equipment } from "./domain";
import { equipmentPageUrl } from "./userAccess";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export async function equipmentLabelsHtml(units: Equipment[], options: { origin: string; companyId: string; company: string; client: string }) {
  const labels = await Promise.all(units.map(async (unit) => {
    const url = equipmentPageUrl(options.origin, options.companyId, unit.id);
    const image = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 360 });
    return `<figure><img src="${image}" alt="QR code"><figcaption><strong>${escapeHtml(unit.name)}</strong>`
      + `<span>${escapeHtml(unit.assetCode ?? unit.serial)}</span><small>${escapeHtml(options.client)}</small>`
      + `<small>Aponte a câmera para ver o histórico ou abrir chamado</small></figcaption></figure>`;
  }));
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas QR · ${escapeHtml(options.client)}</title><style>
body{font-family:Arial,sans-serif;margin:8mm;color:#111}h1{font-size:14px;margin:0 0 6mm}main{display:grid;grid-template-columns:repeat(auto-fill,62mm);gap:4mm}
figure{margin:0;border:1px dashed #999;padding:3mm;display:flex;gap:3mm;align-items:center;break-inside:avoid;height:30mm}
img{width:28mm;height:28mm}figcaption{display:grid;gap:1mm;font-size:9px;overflow:hidden}figcaption strong{font-size:10px}figcaption span{font-family:monospace;font-size:11px}
@media print{h1{display:none}body{margin:5mm}}</style></head><body><h1>${escapeHtml(options.company)} · ${escapeHtml(options.client)} · ${units.length} etiqueta(s)</h1><main>${labels.join("")}</main></body></html>`;
}

/** Abre a janela antes de gerar os QR codes para que o navegador não bloqueie o pop-up. */
export async function printEquipmentLabels(units: Equipment[], options: { origin: string; companyId: string; company: string; client: string }) {
  const target = window.open("", "_blank");
  if (!target) throw new Error("Permita pop-ups deste site para imprimir as etiquetas.");
  target.document.write("<p style=\"font-family:sans-serif\">Gerando etiquetas…</p>");
  try {
    const html = await equipmentLabelsHtml(units, options);
    target.document.open();
    target.document.write(html);
    target.document.close();
    target.focus();
    setTimeout(() => target.print(), 300);
  } catch (cause) {
    target.close();
    throw cause;
  }
}
