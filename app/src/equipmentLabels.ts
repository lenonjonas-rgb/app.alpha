import QRCode from "qrcode";
import { equipmentDisplayCode, equipmentExtraCode } from "./domain";
import type { Equipment } from "./domain";
import { equipmentPageUrl } from "./userAccess";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export type EquipmentLabelOptions = { origin: string; companyId: string; company: string; client: string; logo?: string; phone?: string };

export function formatWhatsApp(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone.trim();
}

const whatsAppIcon = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/><path fill="#fff" d="M17.3 14.6c-.3-.2-1.7-.9-2-1-.3-.1-.5-.1-.7.2l-.9 1.1c-.2.2-.3.2-.6.1a8 8 0 0 1-4-3.5c-.3-.5.3-.5.9-1.6.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6a1.1 1.1 0 0 0-.8.4 3.4 3.4 0 0 0-1 2.5 5.9 5.9 0 0 0 1.2 3.1 13.5 13.5 0 0 0 5.2 4.6c1.9.8 2.7.9 3.6.7.6-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4z"/></svg>`;

export async function equipmentLabelsHtml(units: Equipment[], options: EquipmentLabelOptions) {
  const logo = options.logo && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(options.logo)
    ? `<img class="logo" src="${options.logo}" alt="${escapeHtml(options.company)}">`
    : `<b class="company">${escapeHtml(options.company)}</b>`;
  const phone = options.phone ? formatWhatsApp(options.phone) : "";
  const brand = `<div class="brand"><em>Um equipamento cuidado por</em>${logo}`
    + (phone ? `<span class="whatsapp">${whatsAppIcon}${escapeHtml(phone)}</span>` : "") + `</div>`;
  const labels = await Promise.all(units.map(async (unit) => {
    const url = equipmentPageUrl(options.origin, options.companyId, unit.id);
    const image = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 360 });
    const extra = equipmentExtraCode(unit);
    return `<figure><div class="code"><img src="${image}" alt="QR code"><span class="number">${escapeHtml(equipmentDisplayCode(unit))}</span>`
      + (extra ? `<small class="extra">${escapeHtml(extra)}</small>` : "") + `</div>`
      + `<figcaption><strong>${escapeHtml(unit.name)}</strong><small>${escapeHtml(options.client)}</small>${brand}`
      + `<small class="hint">Aponte a câmera para ver o histórico ou abrir chamado</small></figcaption></figure>`;
  }));
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas QR · ${escapeHtml(options.client)}</title><style>
body{font-family:Arial,sans-serif;margin:8mm;color:#111}h1{font-size:14px;margin:0 0 6mm}main{display:grid;grid-template-columns:repeat(auto-fill,90mm);gap:4mm}
figure{margin:0;border:1px dashed #999;padding:3mm;display:flex;gap:3mm;align-items:center;break-inside:avoid;height:44mm;box-sizing:border-box}
.code{display:grid;justify-items:center;gap:1mm}.code img{width:32mm;height:32mm}.number{font-family:monospace;font-size:18px;font-weight:700;letter-spacing:.5px}.extra{font-size:7px;color:#555}
figcaption{display:grid;gap:1mm;font-size:9px;overflow:hidden;flex:1;text-align:center}figcaption strong{font-size:10px}
.brand{display:grid;justify-items:center;gap:1mm;border-top:1px solid #ddd;padding-top:1.5mm}.brand em{font-style:normal;font-size:9px}
.logo{max-width:40mm;max-height:12mm;object-fit:contain}.company{font-size:12px}
.whatsapp{display:inline-flex;align-items:center;gap:1mm;font-size:11px;font-weight:700}.whatsapp svg{width:4mm;height:4mm}.hint{color:#555;font-size:7px}
@media print{h1{display:none}body{margin:5mm}}</style></head><body><h1>${escapeHtml(options.company)} · ${escapeHtml(options.client)} · ${units.length} etiqueta(s)</h1><main>${labels.join("")}</main></body></html>`;
}

/** Abre a janela antes de gerar os QR codes para que o navegador não bloqueie o pop-up. */
export async function printEquipmentLabels(units: Equipment[], options: EquipmentLabelOptions) {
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
