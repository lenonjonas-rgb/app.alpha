import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, Smartphone } from "lucide-react";
import { Modal } from "./components";

export const apkPath = "/downloads/alpha-tec-tecnicos-debug.apk";

/** Botão do topo para instalar o app Android: QR code para o celular e download direto. */
export function AppDownload() {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState("");
  const url = new URL(apkPath, location.origin).href;
  useEffect(() => {
    if (!open || qr) return;
    void QRCode.toDataURL(url, { margin: 1, width: 220, color: { dark: "#242427" } }).then(setQr).catch(() => setQr(""));
  }, [open, qr, url]);
  return <>
    <button type="button" className="icon-button app-download-trigger" title="Baixar o app no celular"
      aria-label="Baixar o app no celular" onClick={() => setOpen(true)}>
      <Smartphone size={19} />
    </button>
    {open && <Modal title="Baixe o app Alpha Tec no seu celular" onClose={() => setOpen(false)}>
      <div className="modal-body app-download">
        <div className="app-download-qr">
          {qr ? <img src={qr} alt="QR code para baixar o aplicativo" width={220} height={220} /> : <span>Gerando QR code…</span>}
          <small>Aponte a câmera do celular</small>
        </div>
        <div className="app-download-info">
          <p>Leve a agenda, as ordens de serviço, o check-in com GPS e as fotos dos atendimentos para o bolso da sua equipe.</p>
          <ol>
            <li>Aponte a câmera do celular Android para o QR code ou toque em <strong>Baixar APK</strong> no próprio celular.</li>
            <li>Abra o arquivo baixado e, se o Android pedir, permita instalar apps desta fonte.</li>
            <li>Entre com o mesmo usuário e senha do sistema. No app o login fica salvo.</li>
          </ol>
          <a className="button primary" href={apkPath} download><Download size={16} />Baixar APK</a>
          <small className="muted">Disponível para Android 7.0 ou superior.</small>
        </div>
      </div>
    </Modal>}
  </>;
}
