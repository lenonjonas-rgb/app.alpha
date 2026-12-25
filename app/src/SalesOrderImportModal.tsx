import { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Upload } from "lucide-react";
import { currency, displayDate } from "./domain";
import type { Database } from "./domain";
import { Modal } from "./components";
import { downloadFile } from "./useDatabase";
import { importSalesOrders, previewSalesOrderImport, readSalesOrderSheet, refreshSalesOrderImport, salesOrderImportTemplate } from "./salesOrderImport";
import type { ImportedOrder } from "./salesOrderImport";

export function SalesOrderImportModal({ data, commit, onClose, onImported }: {
  data: Database;
  commit: (update: (current: Database) => Database) => void | Promise<void>;
  onClose: () => void;
  onImported: (message: string) => void;
}) {
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportedOrder[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = preview.filter((order) => !order.errors.length);
  const newClients = new Set(valid.filter((order) => order.newClient).map((order) => order.document || order.client)).size;

  async function read(file: File | undefined) {
    if (!file) return;
    setError("");
    setPreview([]);
    setFileName(file.name);
    setBusy(true);
    try {
      setPreview(previewSalesOrderImport(data, await readSalesOrderSheet(file)));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível ler a planilha.");
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    setError("");
    setBusy(true);
    let created: string[] = [];
    try {
      await commit((current) => {
        const result = importSalesOrders(current, refreshSalesOrderImport(current, preview));
        created = result.created;
        return result.data;
      });
      onImported(created.length
        ? `${created.length} pedido${created.length === 1 ? "" : "s"} importado${created.length === 1 ? "" : "s"} em aberto: ${created.join(", ")}.`
        : "Nenhum pedido foi importado.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível importar os pedidos.");
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="Importar pedidos de venda" onClose={onClose} wide>
    <div className="modal-body sales-order-import">
      <p>Envie uma planilha CSV ou XLSX com uma linha por item. Linhas com o mesmo número formam um único pedido, criado na situação
        <strong> Em aberto</strong>, sem lançar estoque nem contas. Clientes não encontrados pelo CPF/CNPJ ou nome são cadastrados automaticamente;
        os itens precisam existir em Produtos (pelo código ou descrição) ou em Serviços (pela descrição).</p>
      <div className="sales-order-import-actions">
        <label className="button secondary"><Upload size={16} />{fileName ? "Trocar planilha" : "Selecionar planilha"}
          <input type="file" accept=".csv,.txt,.xlsx" hidden disabled={busy}
            onChange={(event) => { void read(event.target.files?.[0]); event.target.value = ""; }} /></label>
        <button type="button" className="text-button" onClick={() => downloadFile("modelo-importacao-pedidos.csv", salesOrderImportTemplate, "text/csv;charset=utf-8")}>
          <Download size={15} />Baixar planilha modelo</button>
        {fileName && <span className="muted">{fileName}</span>}
      </div>
      {error && <div className="error-message" role="alert">{error}</div>}
      {preview.length > 0 && <>
        <p>{valid.length} de {preview.length} pedido{preview.length === 1 ? "" : "s"} pronto{valid.length === 1 ? "" : "s"} para importar
          {newClients > 0 && ` · ${newClients} cliente${newClients === 1 ? "" : "s"} novo${newClients === 1 ? "" : "s"}`}.</p>
        <div className="table-scroll"><table>
          <thead><tr><th>Nº na planilha</th><th>Data</th><th>Cliente</th><th>Itens</th><th className="amount">Total (R$)</th><th>Situação</th></tr></thead>
          <tbody>{preview.map((order, index) => <tr key={`${order.number}-${index}`}>
            <td>{order.number || "—"}</td>
            <td>{/^\d{4}-\d{2}-\d{2}$/.test(order.date) ? displayDate(order.date) : order.date || "—"}</td>
            <td>{order.client || "—"}{order.newClient && order.client && <small> · novo cadastro</small>}</td>
            <td>{order.lines.map((line) => line.name ?? (line.code || line.description)).join(", ")}</td>
            <td className="amount">{currency(Math.round((order.lines.reduce((sum, line) => sum + (line.quantity || 0) * (line.price || 0), 0)
              + (order.shipping || 0) - (order.discount || 0)) * 100))}</td>
            <td>{order.errors.length
              ? <span className="sales-order-import-error"><AlertTriangle size={14} aria-hidden="true" />{order.errors.join(" ")}</span>
              : <span className="badge green"><CheckCircle2 size={13} aria-hidden="true" />Pronto</span>}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
    </div>
    <div className="modal-footer">
      <button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
      <button type="button" className="button primary" disabled={busy || !valid.length} onClick={() => { void confirm(); }}>
        {busy ? "Processando..." : `Importar ${valid.length || ""} pedido${valid.length === 1 ? "" : "s"}`}</button>
    </div>
  </Modal>;
}
