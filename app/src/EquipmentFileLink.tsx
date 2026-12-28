import { useState } from "react";
import { makeId } from "./domain";
import type { Database } from "./domain";
import type { ProposalRow } from "./assemblyImport";
import { TableMapping } from "./AssemblyImportPanel";
import { matchProposalModels, proposalLinks } from "./equipmentCatalogData";
import { mappedRows, tableDefaults } from "./proposalTables";
import type { ProposalTable } from "./proposalTables";
import { errorMessage } from "./useDatabase";

type Row = ProposalRow & { id: string; modelId: string; source?: string };
type Source = ProposalTable & { id: string };

/** Links equipment to a client from a proposal file (PDF, spreadsheet or image), without prices. */
export function EquipmentFileLink({ data, saving, onLink, onCancel }: {
  data: Database;
  saving: boolean;
  onLink: (links: { modelId: string; quantity: number }[]) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [texts, setTexts] = useState<{ label: string; text: string; recognized: boolean }[]>([]);
  const [forceOcr, setForceOcr] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const models = data.equipmentModels.filter((model) => !model.archived &&
    data.equipmentBrands.some((brand) => brand.id === model.brandId && !brand.archived));
  const brandName = (brandId: string) => data.equipmentBrands.find((brand) => brand.id === brandId)?.name ?? "";
  const toRows = (items: ProposalRow[], source?: string): Row[] => items.map((item) => {
    const matches = matchProposalModels(data, item);
    return { ...item, quantity: item.quantity || "1", id: makeId(), source, modelId: matches.length === 1 ? matches[0].id : "" };
  });
  const total = rows.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  const missing = rows.filter((row) => !row.modelId).length;

  async function load(files: File[]) {
    if (!files.length) return;
    if (files.length > 10) { setError("Selecione até 10 arquivos por vez."); return; }
    setProgress("Preparando leitura…"); setError("");
    const tables: Source[] = [], found: Row[] = [], read: typeof texts = [], issues: string[] = [];
    try {
      const { readAssemblyProposal } = await import("./readAssemblyProposal");
      for (const file of files) {
        setProgress(`Lendo ${file.name}…`);
        try {
          const result = await readAssemblyProposal(file, forceOcr, setProgress);
          if (result.documentText || !result.tables.length)
            read.push({ label: file.name, text: result.text, recognized: result.tables.length > 0 });
          for (const table of result.tables) {
            const source = { ...table, id: makeId() };
            const { mapping, start } = tableDefaults(source.cells);
            tables.push(source);
            if (mapping.code >= 0 && start <= source.cells.length) found.push(...toRows(mappedRows(source, mapping, start), source.id));
          }
        } catch (cause) { issues.push(`${file.name}: ${errorMessage(cause)}`); }
      }
      setRows(found); setSources(tables); setTexts(read);
      if (!found.length && !issues.length) issues.push("Nenhum equipamento reconhecido no arquivo. Ajuste o mapeamento das colunas ou adicione as linhas manualmente.");
    } catch (cause) { issues.push(errorMessage(cause)); }
    finally { setError(issues.join("\n")); setProgress(""); }
  }
  const update = (id: string, patch: Partial<Row>) => setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));

  async function confirm() {
    if (progress || saving) return;
    let links;
    try { links = proposalLinks(rows); } catch (cause) { setError(errorMessage(cause)); return; }
    setError("");
    if (await onLink(links)) { setRows([]); setSources([]); setTexts([]); }
  }

  return <div className="equipment-link-fields assembly-import">
    <h3>Vincular equipamentos por arquivo</h3>
    <p>Envie o PDF, planilha ou foto da proposta. Os códigos são comparados com o catálogo de Equipamentos; confira a prévia e as quantidades antes de confirmar. Os valores do arquivo são ignorados e o arquivo não é enviado ao servidor.</p>
    {error && <p className="error-message preserve-lines" role="alert">{error}</p>}
    <label className="field">Arquivos da proposta
      <input type="file" multiple accept=".csv,.xlsx,.pdf,.png,.jpg,.jpeg,.webp" disabled={!!progress || saving}
        onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void load(files); }} />
      <small>Selecionar novamente substitui a prévia. Até 25 MB por arquivo e 40 páginas por PDF.</small>
    </label>
    <label className="checkbox-field"><input type="checkbox" checked={forceOcr} disabled={!!progress || saving} onChange={(event) => setForceOcr(event.target.checked)} />Forçar leitura por imagem de todas as páginas do PDF</label>
    {progress && <p role="status">{progress}</p>}
    {sources.map((source) => <TableMapping key={source.id} source={source} mode="quote" disabled={!!progress || saving} onApply={(items) =>
      setRows((current) => [...current.filter((row) => row.source !== source.id), ...toRows(items, source.id)])} />)}
    {texts.map(({ label, text, recognized }, index) => <details key={index}>
      <summary>{label}: {recognized ? "conferir texto extraído" : "tabela não reconhecida — adicione as linhas manualmente"}</summary>
      <pre className="assembly-source-text">{text.trim() || "Nenhum texto foi reconhecido."}</pre>
    </details>)}
    <div className="section-heading"><h3>Prévia — {rows.length} linha(s) · {total} unidade(s)</h3>
      <button type="button" className="button secondary" disabled={!!progress || saving}
        onClick={() => setRows((current) => [...current, { id: makeId(), code: "", description: "", quantity: "1", modelId: "" }])}>Adicionar linha</button>
    </div>
    {missing > 0 && <p role="status">{missing} linha(s) sem equipamento do catálogo. Escolha o modelo ou remova a linha.</p>}
    {rows.length > 0 && <div className="table-scroll assembly-table"><table>
      <thead><tr><th>Código</th><th>Descrição no arquivo</th><th>Equipamento do catálogo</th><th>Qtd.</th><th>Ações</th></tr></thead>
      <tbody>{rows.map((row, index) => {
        const matches = matchProposalModels(data, row);
        const options = matches.length ? matches : models;
        return <tr key={row.id}>
          <td><input aria-label={`Código, linha ${index + 1}`} maxLength={100} value={row.code}
            onChange={(event) => { const next = { ...row, code: event.target.value }; const found = matchProposalModels(data, next);
              update(row.id, { code: next.code, modelId: found.length === 1 ? found[0].id : found.some((model) => model.id === row.modelId) ? row.modelId : "" }); }} /></td>
          <td><input aria-label={`Descrição, linha ${index + 1}`} maxLength={800} value={row.description} onChange={(event) => update(row.id, { description: event.target.value })} /></td>
          <td><select aria-label={`Equipamento do catálogo, linha ${index + 1}`} value={row.modelId} onChange={(event) => update(row.id, { modelId: event.target.value })}>
            <option value="">{matches.length ? "Selecione entre os modelos com este código" : "Não encontrado — escolha no catálogo"}</option>
            {(options.some((model) => model.id === row.modelId) ? options : [...options, ...models.filter((model) => model.id === row.modelId)])
              .map((model) => <option key={model.id} value={model.id}>{[model.code, model.name, brandName(model.brandId), model.line].filter(Boolean).join(" · ")}</option>)}
          </select></td>
          <td><input aria-label={`Quantidade, linha ${index + 1}`} type="number" min={1} max={10000} step={1} value={row.quantity}
            onChange={(event) => update(row.id, { quantity: event.target.value })} /></td>
          <td><button type="button" className="text-button" aria-label={`Remover linha ${index + 1}`}
            onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}>Remover</button></td>
        </tr>;
      })}</tbody>
    </table></div>}
    <div className="row-actions">
      <button type="button" className="button secondary" disabled={saving} onClick={onCancel}>Cancelar vínculo</button>
      <button type="button" className="button primary" disabled={!!progress || saving || !rows.length} onClick={() => void confirm()}>
        {saving ? "Salvando…" : `Confirmar vínculo de ${total} unidade(s)`}</button>
    </div>
  </div>;
}
