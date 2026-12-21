import { useState } from "react";
import { Modal } from "./components";
import { currency, makeId, supplierEquipmentKey } from "./domain";
import type { Database } from "./domain";
import { catalogByCode, detectProposalIssuer, proposalIssuers, proposalSearchKey, saveAssemblyImport } from "./assemblyImport";
import type { AssemblyRow, ImportMode, ProposalRow } from "./assemblyImport";
import { mappedRows, tableDefaults } from "./proposalTables";
import type { Mapping, ProposalTable } from "./proposalTables";
import { errorMessage } from "./useDatabase";
import "./AssemblyImportPanel.css";

type Props = { data: Database; commit: (update: (data: Database) => Database) => void; mode: ImportMode; onOpenQuote?: (id: string) => void };
type DraftRow = AssemblyRow & { id: string; source?: string };
type Source = ProposalTable & { id: string };
const emptyRow: ProposalRow = { code: "", description: "", quantity: "1" };

export function AssemblyImportPanel(props: Props) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  return <section className="assembly-import">
    <div className="section-heading">
      {props.mode === "catalog" && <div>
        <h2>Equipamentos de fornecedores</h2>
        <p>{props.data.supplierEquipment.length} equipamento(s) com preço de montagem cadastrado, separados por empresa e código.</p>
      </div>}
      <button type="button" className="button secondary" onClick={() => { setOpen(true); setNotice(""); }}>
        {props.mode === "catalog" ? "Importar equipamentos da proposta" : "Orçamento de montagem por arquivo"}
      </button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {open && <ImportDialog {...props} onClose={() => setOpen(false)} onSaved={(id) => {
      setOpen(false);
      setNotice(props.mode === "catalog" ? "Catálogo de montagem atualizado." : "Orçamento de montagem criado em rascunho.");
      if (props.mode === "quote") props.onOpenQuote?.(id);
    }} />}
  </section>;
}

function TableMapping({ source, onApply, disabled }: { source: Source; onApply: (rows: ProposalRow[]) => void; disabled: boolean }) {
  const initial = tableDefaults(source.cells);
  const [mapping, setMapping] = useState(initial.mapping);
  const [start, setStart] = useState(initial.start);
  const [error, setError] = useState("");
  const count = source.cells.reduce((max, row) => Math.max(max, row.length), 0);
  const names: Record<keyof Mapping, string> = { code: "Código", description: "Descrição", quantity: "Quantidade" };
  return <details>
    <summary>{source.label} — mapear colunas ({source.cells.length} linhas)</summary>
    <div className="table-scroll"><table><tbody>{source.cells.slice(Math.max(0, start - 2), Math.max(0, start - 2) + 4)
      .map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>)}</tbody></table></div>
    <div className="form-grid">
      <label className="field">Primeira linha de itens<input type="number" min={1} max={source.cells.length} value={start || ""} onChange={(event) => setStart(Number(event.target.value))} /></label>
      {(Object.keys(names) as (keyof Mapping)[]).map((field) => <label className="field" key={field}>{names[field]}
        <select value={mapping[field]} onChange={(event) => setMapping({ ...mapping, [field]: Number(event.target.value) })}>
          <option value={-1}>{field === "quantity" ? "Sem coluna (usar 1)" : "Selecione"}</option>
          {Array.from({ length: count }, (_, index) => <option key={index} value={index}>Coluna {index + 1}: {source.cells[start - 2]?.[index] || source.cells[start - 1]?.[index] || "—"}</option>)}
        </select>
      </label>)}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    <button type="button" className="button secondary" disabled={disabled} onClick={() => {
      try {
        const rows = mappedRows(source, mapping, start);
        if (!rows.length) throw new Error("Nenhuma linha encontrada com este mapeamento.");
        onApply(rows);
        setError("");
      } catch (cause) { setError(errorMessage(cause)); }
    }}>Aplicar mapeamento à prévia</button>
  </details>;
}

function ImportDialog({ data, commit, mode, onClose, onSaved }: Props & { onClose: () => void; onSaved: (id: string) => void }) {
  const [company, setCompany] = useState("");
  const [query, setQuery] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientQuery, setClientQuery] = useState("");
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [readText, setReadText] = useState<{ label: string; text: string; recognized: boolean }[]>([]);
  const [forceOcr, setForceOcr] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const catalog = catalogByCode(data);
  const companies = proposalIssuers(data);
  const selected = companies.find((item) => item.value === company);
  const visibleCompanies = companies.filter((item) => item.value === company ||
    proposalSearchKey(`${item.name} ${item.document}`).includes(proposalSearchKey(query)));
  const importRows = (items: ProposalRow[], source?: string): DraftRow[] => items.map((row) => ({ ...row, id: makeId(), source }));

  async function load(files: File[]) {
    if (!files.length) return;
    if (files.length > 10) { setError("Selecione até 10 arquivos por vez."); return; }
    setProgress("Preparando leitura…");
    setError("");
    setSuggestion("");
    const tables: Source[] = [], drafts: DraftRow[] = [], issues: string[] = [];
    const extracted: typeof readText = [], issuers: string[] = [];
    try {
      const { readAssemblyProposal } = await import("./readAssemblyProposal");
      for (const file of files) {
        setProgress(`Lendo ${file.name}…`);
        try {
          const result = await readAssemblyProposal(file, forceOcr, setProgress);
          issuers.push(detectProposalIssuer(data, result.text));
          if (result.documentText || !result.tables.length)
            extracted.push({ label: file.name, text: result.text, recognized: result.tables.length > 0 });
          for (const table of result.tables) {
            const source = { ...table, id: makeId() };
            const { mapping, start } = tableDefaults(source.cells);
            tables.push(source);
            if (mapping.code >= 0 && start <= source.cells.length)
              drafts.push(...importRows(mappedRows(source, mapping, start), source.id));
          }
        } catch (cause) { issues.push(`${file.name}: ${errorMessage(cause)}`); }
      }
      const names = new Set(issuers.filter(Boolean));
      if (names.size > 1) issues.push("Foram encontradas empresas diferentes. Importe os documentos de cada emitente separadamente.");
      if (names.size > 1) return;
      const detected = issuers.length && issuers.every((issuer) => issuer && issuer === issuers[0]) ? issuers[0] : "";
      setSuggestion(detected);
      setCompany(detected);
      setRows(drafts);
      setSources(tables);
      setReadText(extracted);
    } catch (cause) {
      issues.push(errorMessage(cause));
    } finally {
      setError(issues.join("\n"));
      setProgress("");
    }
  }

  function update(id: string, patch: Partial<AssemblyRow>) {
    setRows((current) => current.map((row) => row.id === id ? { ...row, ...patch } : row));
  }

  return <Modal title={mode === "catalog" ? "Importar equipamentos de fornecedores" : "Criar orçamento de montagem"} onClose={progress ? () => {} : onClose}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const quoteId = makeId();
      try {
        const input = { mode, company, rows, clientId, quoteId };
        commit((current) => saveAssemblyImport(current, input));
        onSaved(quoteId);
      } catch (cause) { setError(errorMessage(cause)); }
    }}>
      <div className="modal-body assembly-import">
        <p>Selecione arquivos da <strong>mesma empresa emitente</strong> e confira os itens antes de salvar. Os arquivos não são enviados ao servidor.</p>
        <label className="field">Arquivos da proposta
          <input type="file" multiple accept=".csv,.xlsx,.pdf,.png,.jpg,.jpeg,.webp" disabled={!!progress}
            onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void load(files); }} />
          <small>Selecionar novamente substitui a prévia. Até 25 MB por arquivo e 40 páginas por PDF.</small>
        </label>
        <label className="checkbox-field"><input type="checkbox" checked={forceOcr} disabled={!!progress} onChange={(event) => setForceOcr(event.target.checked)} />Forçar leitura por imagem de todas as páginas do PDF</label>
        {progress && <p role="status">{progress}</p>}
        {error && <p className="error-message preserve-lines" role="alert">{error}</p>}
        {sources.map((source) => <TableMapping key={source.id} source={source} disabled={!!progress} onApply={(items) =>
          setRows((current) => [...current.filter((row) => row.source !== source.id), ...importRows(items, source.id)])} />)}
        {readText.map(({ label, text, recognized }, index) => <details key={index}>
          <summary>{label}: {recognized ? "conferir texto extraído" : "tabela não reconhecida — adicione as linhas manualmente"}</summary>
          <pre className="assembly-source-text">{text.trim() || "Nenhum texto foi reconhecido."}</pre>
        </details>)}
        <div className="form-grid">
          <label className="field">Buscar empresa emitente<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou CPF/CNPJ" /></label>
          <label className="field">Empresa emitente *
            <select required value={company} onChange={(event) => setCompany(event.target.value)}>
              <option value="">Selecione uma empresa cadastrada</option>
              {visibleCompanies.map((item) => <option key={item.value} value={item.value}>{item.name} ({item.kind}) {item.document}</option>)}
            </select>
            <small>{suggestion && suggestion === company ? "Sugerida pelo arquivo. Confirme se é a emitente correta."
              : "Escolha o fornecedor em Compras ou uma empresa ativa em Clientes."}</small>
          </label>
          {mode === "quote" && <>
            <label className="field">Buscar cliente da montagem<input type="search" value={clientQuery} onChange={(event) => setClientQuery(event.target.value)} /></label>
            <label className="field">Cliente da montagem *<select required value={clientId} onChange={(event) => setClientId(event.target.value)}>
              <option value="">Selecione o cliente que receberá a montagem</option>
              {data.clients.filter((item) => item.active && (item.id === clientId ||
                proposalSearchKey(`${item.name} ${item.document}`).includes(proposalSearchKey(clientQuery))))
                .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
          </>}
        </div>
        {mode === "catalog" && selected && <details>
          <summary>Consultar equipamentos cadastrados em {selected.name}</summary>
          <div className="table-scroll assembly-table"><table><tbody>{data.supplierEquipment.filter((item) => item.company === company).map((item) =>
            <tr key={item.id}><td>{item.code}</td><td>{item.description}</td><td>{currency(item.assemblyPrice)}</td>
              <td><button type="button" className="text-button" disabled={!!progress} onClick={() => setRows((current) =>
                [...current, ...importRows([{ ...item, quantity: "1" }])])}>Editar na prévia</button></td></tr>)}</tbody></table></div>
        </details>}
        <div className="section-heading"><h3>Prévia — {rows.length} linha(s)</h3>
          <button type="button" className="button secondary" disabled={!!progress} onClick={() => setRows((current) => [...current, ...importRows([emptyRow])])}>Adicionar linha</button>
        </div>
        {rows.length > 0 && <div className="table-scroll assembly-table"><table>
          <thead><tr><th>Código</th><th>Descrição no arquivo</th><th>Qtd.</th><th>Montagem / unidade</th><th>Ações</th></tr></thead>
          <tbody>{rows.map((row, index) => {
            const existing = catalog.get(supplierEquipmentKey(company, row.code));
            const price = row.price ?? (existing ? (existing.assemblyPrice / 100).toFixed(2).replace(".", ",") : "");
            return <tr key={row.id}>
              <td><input aria-label={`Código, linha ${index + 1}`} required maxLength={100} value={row.code} onChange={(event) => update(row.id, { code: event.target.value, price: undefined })} /></td>
              <td><input aria-label={`Descrição, linha ${index + 1}`} required maxLength={800} value={row.description} onChange={(event) => update(row.id, { description: event.target.value })} /></td>
              <td><input aria-label={`Quantidade, linha ${index + 1}`} required type="number" min="1" max="10000" value={row.quantity} onChange={(event) => update(row.id, { quantity: event.target.value })} /></td>
              <td>{mode === "catalog"
                ? <input aria-label={`Preço da montagem, linha ${index + 1}`} inputMode="decimal" required placeholder="Ex.: 150,00" value={price} onChange={(event) => update(row.id, { price: event.target.value })} />
                : existing ? <span title={existing.description}>{currency(existing.assemblyPrice)}</span> : <strong>Não cadastrado</strong>}</td>
              <td><button type="button" className="text-button" aria-label={`Remover linha ${index + 1}`} onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}>Remover</button></td>
            </tr>;
          })}</tbody>
        </table></div>}
        <p>{mode === "catalog" ? "Informe apenas o preço unitário da montagem. Códigos já cadastrados para a mesma empresa serão atualizados."
          : "O orçamento usa a descrição e o preço de montagem do catálogo, multiplicado pela quantidade. A OS só pode ser gerada após a aprovação."}</p>
      </div>
      <footer className="modal-footer">
        <button type="button" className="button secondary" disabled={!!progress} onClick={onClose}>Cancelar</button>
        <button className="button primary" disabled={!!progress || !rows.length}>{mode === "catalog" ? "Salvar equipamentos" : "Criar orçamento em rascunho"}</button>
      </footer>
    </form>
  </Modal>;
}
