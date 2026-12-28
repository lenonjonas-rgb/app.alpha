import { useEffect, useRef, useState } from "react";
import { Modal } from "./components";
import { currency, makeId, supplierEquipmentKey } from "./domain";
import type { Database } from "./domain";
import { applyCnpjRegistration, catalogByCode, detectProposalIssuer, detectProposalRecipient, emptyProposalClient, extractProposalParty, issuerClientDraft, newCatalogRows, newProposalClient, proposalIssuers, proposalSearchKey, saveAssemblyImport, serviceClientForIssuer } from "./assemblyImport";
import type { AssemblyRow, ImportMode, ProposalClientDraft, ProposalRow } from "./assemblyImport";
import { isValidCnpj, lookupCompanyByCnpj, normalizeCnpj } from "./cnpj";
import { mappedRows, tableDefaults } from "./proposalTables";
import type { Mapping, ProposalTable } from "./proposalTables";
import { errorMessage } from "./useDatabase";
import "./AssemblyImportPanel.css";

type Props = { data: Database; commit: (update: (data: Database) => Database) => void | Promise<void>; mode: ImportMode; onOpenQuote?: (id: string) => void };
type DraftRow = AssemblyRow & { id: string; source?: string };
type Source = ProposalTable & { id: string };
const emptyRow: ProposalRow = { code: "", description: "", quantity: "1" };

export function AssemblyImportPanel(props: Props) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  return <section className="assembly-import">
    <div className="section-heading">
      <button type="button" className="button secondary" onClick={() => { setOpen(true); setNotice(""); }}>
        {props.mode === "catalog" ? "Importar equipamentos da proposta" : "Orçamento de montagem por arquivo"}
      </button>
    </div>
    {notice && <p role="status">{notice}</p>}
    {open && <ImportDialog {...props} onClose={() => setOpen(false)} onSaved={(id) => {
      setOpen(false);
      setNotice(props.mode === "catalog" ? "Equipamentos cadastrados." : "Orçamento de montagem criado em rascunho. Os equipamentos serão vinculados ao cliente que receberá a montagem quando ele for aprovado.");
      if (props.mode === "quote") props.onOpenQuote?.(id);
    }} />}
  </section>;
}

export function TableMapping({ source, onApply, disabled, mode }: { source: Source; onApply: (rows: ProposalRow[]) => void; disabled: boolean; mode: ImportMode }) {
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
      {(Object.keys(names) as (keyof Mapping)[]).filter((field) => mode !== "catalog" || field !== "quantity").map((field) => <label className="field" key={field}>{names[field]}
        <select value={mapping[field]} onChange={(event) => setMapping({ ...mapping, [field]: Number(event.target.value) })}>
          <option value={-1}>{field === "quantity" ? "Sem coluna (usar 1)" : "Selecione"}</option>
          {Array.from({ length: count }, (_, index) => <option key={index} value={index}>Coluna {index + 1}: {source.cells[start - 2]?.[index] || source.cells[start - 1]?.[index] || "—"}</option>)}
        </select>
      </label>)}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    <button type="button" className="button secondary" disabled={disabled} onClick={() => {
      try {
        const rows = mappedRows(source, mode === "catalog" ? { ...mapping, quantity: -1 } : mapping, start);
        if (!rows.length) throw new Error("Nenhuma linha encontrada com este mapeamento.");
        onApply(rows);
        setError("");
      } catch (cause) { setError(errorMessage(cause)); }
    }}>Aplicar mapeamento à prévia</button>
  </details>;
}

function ClientSelect({ data, label, search, placeholder, value, query, hint, onQuery, onChange, draft, onDraft, lookup, onLookup }: {
  data: Database; label: string; search: string; placeholder: string; value: string; query: string; hint: string;
  onQuery: (value: string) => void; onChange: (value: string) => void;
  draft: ProposalClientDraft; onDraft: (patch: Partial<ProposalClientDraft>) => void; lookup: string; onLookup: () => void;
}) {
  const creating = value === newProposalClient;
  const field = (key: keyof ProposalClientDraft, title: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <label className="field">{title}<input value={draft[key]} onChange={(event) => onDraft({ [key]: event.target.value })} {...extra} /></label>;
  return <>
    <label className="field">{search}<input type="search" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Nome ou CPF/CNPJ" /></label>
    <label className="field">{label}<select required value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      <option value={newProposalClient}>+ Cadastrar novo cliente com os dados da proposta</option>
      {data.clients.filter((item) => item.active && (item.id === value ||
        proposalSearchKey(`${item.name} ${item.document}`).includes(proposalSearchKey(query))))
        .map((item) => <option key={item.id} value={item.id}>{item.name}{item.group ? ` (${item.group})` : ""}</option>)}
    </select><small>{creating ? "O cadastro será criado em Clientes ao salvar o orçamento. Confira e complete os dados abaixo." : hint}</small></label>
    {creating && <fieldset className="full form-grid assembly-new-client">
      <legend>Novo cliente — {label.replace(/\s*\*$/, "")}</legend>
      <label className="field">CPF/CNPJ
        <input value={draft.document} maxLength={20} inputMode="text" placeholder="Digite o CNPJ para buscar os dados"
          onChange={(event) => onDraft({ document: event.target.value })} />
        <small>{lookup || "Com CNPJ válido, os dados são buscados automaticamente. Para CPF, sem documento ou se a busca falhar, preencha os campos manualmente."} <button type="button" className="text-button" onClick={onLookup}>Consultar novamente</button></small>
      </label>
      {field("name", "Nome *", { required: true, maxLength: 160 })}
      {field("phone", "Telefone", { type: "tel", maxLength: 100 })}
      {field("email", "E-mail", { type: "email", maxLength: 254 })}
      <label className="field full">Logradouro<input value={draft.address} maxLength={600} placeholder="Rua, avenida…" onChange={(event) => onDraft({ address: event.target.value })} /></label>
      {field("number", "Número", { maxLength: 20 })}
      {field("complement", "Complemento", { maxLength: 120, placeholder: "Sala, bloco, loja…" })}
      {field("district", "Bairro", { maxLength: 120 })}
      {field("postalCode", "CEP", { maxLength: 9, inputMode: "numeric" })}
      {field("city", "Cidade", { maxLength: 120 })}
      {field("state", "UF", { maxLength: 2, pattern: "[A-Za-z]{2}" })}
      <label className="field">Grupo
        <select value={draft.group} onChange={(event) => onDraft({ group: event.target.value })}>
          <option value="">Sem grupo</option>
          {["Academias", "Condominios", "Residencial", "Revendedor", "Outros"].map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
    </fieldset>}
  </>;
}

function ImportDialog({ data, commit, mode, onClose, onSaved }: Props & { onClose: () => void; onSaved: (id: string) => void }) {
  const [company, setCompany] = useState("");
  const [brand, setBrand] = useState("");
  const [line, setLine] = useState("");
  const [query, setQuery] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientQuery, setClientQuery] = useState("");
  const [assemblyClientId, setAssemblyClientId] = useState("");
  const [assemblyQuery, setAssemblyQuery] = useState("");
  const [detectedClients, setDetectedClients] = useState({ service: "", assembly: "" });
  type Role = "service" | "assembly";
  const [drafts, setDrafts] = useState<Record<Role, ProposalClientDraft>>(
    { service: emptyProposalClient("Revendedor"), assembly: emptyProposalClient() });
  const [lookups, setLookups] = useState<Record<Role, string>>({ service: "", assembly: "" });
  const [proposalText, setProposalText] = useState("");
  const editDraft = (role: Role, patch: Partial<ProposalClientDraft>) =>
    setDrafts((current) => ({ ...current, [role]: { ...current[role], ...patch } }));
  async function completeFromCnpj(role: Role, document: string, manual: boolean) {
    const cnpj = normalizeCnpj(document);
    if (!isValidCnpj(cnpj)) {
      if (manual) setLookups((current) => ({ ...current, [role]: "Informe um CNPJ válido para consultar ou preencha os dados manualmente." }));
      return;
    }
    looked.current[role] = cnpj;
    setLookups((current) => ({ ...current, [role]: "Consultando o cadastro público da empresa…" }));
    try {
      const registration = await lookupCompanyByCnpj(cnpj);
      setDrafts((current) => normalizeCnpj(current[role].document) !== cnpj ? current
        : { ...current, [role]: applyCnpjRegistration(current[role], registration) });
      setLookups((current) => ({ ...current, [role]: "Dados do CNPJ preenchidos. Confira e informe o número e o complemento do endereço." }));
    } catch (cause) {
      looked.current[role] = "";
      setLookups((current) => ({ ...current, [role]: `Não foi possível consultar o CNPJ (${errorMessage(cause)}). Preencha os dados manualmente.` }));
    }
  }
  function prepareNewClient(role: Role, draft: ProposalClientDraft) {
    setDrafts((current) => ({ ...current, [role]: draft }));
    setLookups((current) => ({ ...current, [role]: "" }));
    looked.current[role] = "";
    return Boolean(draft.name || draft.document);
  }
  const looked = useRef<Record<Role, string>>({ service: "", assembly: "" });
  const serviceCnpj = mode === "quote" && clientId === newProposalClient ? normalizeCnpj(drafts.service.document) : "";
  const assemblyCnpj = mode === "quote" && assemblyClientId === newProposalClient ? normalizeCnpj(drafts.assembly.document) : "";
  const autoLookup = useRef(completeFromCnpj);
  useEffect(() => { autoLookup.current = completeFromCnpj; });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const [role, cnpj] of [["service", serviceCnpj], ["assembly", assemblyCnpj]] as const)
        if (isValidCnpj(cnpj) && looked.current[role] !== cnpj) void autoLookup.current(role, cnpj, false);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [serviceCnpj, assemblyCnpj]);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [readText, setReadText] = useState<{ label: string; text: string; recognized: boolean }[]>([]);
  const [forceOcr, setForceOcr] = useState(false);
  const [progress, setProgress] = useState("");
  const [pendingRows, setPendingRows] = useState<DraftRow[] | null>(null);
  const saving = pendingRows !== null;
  const [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const catalog = catalogByCode(data);
  const companies = proposalIssuers(data);
  const matchingCodes = new Map<string, number>();
  if (mode === "quote") {
    const codes = new Set(rows.map((row) => supplierEquipmentKey("", row.code)));
    for (const item of data.equipmentModels) {
      if (item.code && item.supplier && codes.has(supplierEquipmentKey("", item.code)))
        matchingCodes.set(item.supplier, (matchingCodes.get(item.supplier) ?? 0) + 1);
    }
  }
  const chooseCompany = (value: string, text = proposalText) => {
    setCompany(value);
    if (!brand.trim()) setBrand(companies.find((item) => item.value === value)?.name ?? "");
    const serviceClient = value ? serviceClientForIssuer(data, value) : "";
    if (mode === "quote") {
      if (serviceClient) setClientId(serviceClient);
      else if ((value || text) && prepareNewClient("service", issuerClientDraft(data, value, text)))
        setClientId((current) => current && current !== newProposalClient ? current : newProposalClient);
    }
    return serviceClient;
  };
  const visibleCompanies = companies.filter((item) => item.value === company ||
    proposalSearchKey(`${item.name} ${item.document}`).includes(proposalSearchKey(query)));
  const visibleRows = mode === "catalog" ? newCatalogRows(data, company, rows) : rows;
  const previewRows = pendingRows ?? visibleRows;
  const ignoredRows = rows.length - visibleRows.length;
  const importRows = (items: ProposalRow[], source?: string): DraftRow[] => items.map((row) => ({ ...row, id: makeId(), source }));

  async function load(files: File[]) {
    if (!files.length) return;
    if (files.length > 10) { setError("Selecione até 10 arquivos por vez."); return; }
    setProgress("Preparando leitura…");
    setError("");
    setSuggestion("");
    const tables: Source[] = [], drafts: DraftRow[] = [], issues: string[] = [];
    const extracted: typeof readText = [], issuers: string[] = [], texts: string[] = [];
    try {
      const { readAssemblyProposal } = await import("./readAssemblyProposal");
      for (const file of files) {
        setProgress(`Lendo ${file.name}…`);
        try {
          const result = await readAssemblyProposal(file, forceOcr, setProgress);
          issuers.push(detectProposalIssuer(data, result.text));
          texts.push(result.text);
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
      const text = texts.join("\n");
      setProposalText(text);
      const serviceClient = chooseCompany(detected, text);
      if (mode === "quote") {
        const recipients = new Set(texts.map((text) => detectProposalRecipient(data, text, serviceClient)).filter(Boolean));
        const recipient = recipients.size === 1 ? [...recipients][0] : "";
        if (recipient) setAssemblyClientId(recipient);
        else {
          const draft = texts.map((text) => extractProposalParty(text, "recipient")).find((item) => item.name) ?? emptyProposalClient();
          if (prepareNewClient("assembly", draft)) setAssemblyClientId(newProposalClient);
        }
        setDetectedClients({ service: serviceClient, assembly: recipient });
      }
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

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (progress || saving) return;
    const quoteId = makeId();
    const input = { mode, company, rows: visibleRows, clientId, assemblyClientId, quoteId, brand, line,
      newClients: { service: clientId === newProposalClient ? drafts.service : undefined,
        assembly: assemblyClientId === newProposalClient ? drafts.assembly : undefined } };
    setError("");
    setPendingRows(visibleRows);
    try {
      await commit((current) => saveAssemblyImport(current, input));
      onSaved(quoteId);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPendingRows(null);
    }
  }

  return <Modal title={mode === "catalog" ? "Importar equipamentos de fornecedores" : "Criar orçamento de montagem"} onClose={progress || saving ? () => {} : onClose}>
    <form onSubmit={submit}>
      <fieldset className="modal-body assembly-import assembly-import-fields" disabled={saving}>
        {saving && <p role="status">Aguardando confirmação da gravação…</p>}
        {error && <p className="error-message preserve-lines" role="alert">{error}</p>}
        <p>Selecione arquivos da <strong>mesma empresa emitente</strong> e confira os itens antes de salvar. Os arquivos não são enviados ao servidor.</p>
        <label className="field">Arquivos da proposta
          <input type="file" multiple accept=".csv,.xlsx,.pdf,.png,.jpg,.jpeg,.webp" disabled={!!progress}
            onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void load(files); }} />
          <small>Selecionar novamente substitui a prévia. Até 25 MB por arquivo e 40 páginas por PDF.</small>
        </label>
        <label className="checkbox-field"><input type="checkbox" checked={forceOcr} disabled={!!progress} onChange={(event) => setForceOcr(event.target.checked)} />Forçar leitura por imagem de todas as páginas do PDF</label>
        {progress && <p role="status">{progress}</p>}
        {sources.map((source) => <TableMapping key={source.id} source={source} mode={mode} disabled={!!progress} onApply={(items) =>
          setRows((current) => [...current.filter((row) => row.source !== source.id), ...importRows(items, source.id)])} />)}
        {readText.map(({ label, text, recognized }, index) => <details key={index}>
          <summary>{label}: {recognized ? "conferir texto extraído" : "tabela não reconhecida — adicione as linhas manualmente"}</summary>
          <pre className="assembly-source-text">{text.trim() || "Nenhum texto foi reconhecido."}</pre>
        </details>)}
        <div className="form-grid">
          <label className="field">Buscar empresa emitente<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome ou CPF/CNPJ" /></label>
          <label className="field">Empresa emitente *
            <select required value={company} onChange={(event) => chooseCompany(event.target.value)}>
              <option value="">Selecione uma empresa cadastrada</option>
              {visibleCompanies.map((item) => <option key={item.value} value={item.value}>{item.name} ({item.kind}) {item.document}
                {!!matchingCodes.get(item.value) && ` — ${matchingCodes.get(item.value)} código(s) no catálogo`}
              </option>)}
            </select>
            <small>{mode === "quote" ? "Selecione o mesmo cadastro de empresa usado na importação dos equipamentos."
              : suggestion && suggestion === company ? "Sugerida pelo arquivo. Confirme se é a emitente correta."
                : "Escolha o fornecedor em Compras ou uma empresa ativa em Clientes."}</small>
          </label>
          {mode === "catalog" && <>
            <label className="field">Marca dos equipamentos *
              <input required maxLength={160} list="assembly-import-brands" value={brand} onChange={(event) => setBrand(event.target.value)} placeholder="Ex.: Movement" />
              <datalist id="assembly-import-brands">{data.equipmentBrands.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.name} />)}</datalist>
              <small>Escolha uma marca cadastrada ou digite uma nova.</small>
            </label>
            <label className="field">Linha dos equipamentos
              <input maxLength={200} value={line} onChange={(event) => setLine(event.target.value)} placeholder="Opcional" />
            </label>
          </>}
          {mode === "quote" && <>
            <ClientSelect data={data} label="Cliente da prestação do serviço (emitente) *" search="Buscar cliente da prestação"
              placeholder="Selecione o cliente que contratou a montagem" value={clientId} query={clientQuery}
              onQuery={setClientQuery} onChange={setClientId}
              draft={drafts.service} onDraft={(patch) => editDraft("service", patch)} lookup={lookups.service}
              onLookup={() => void completeFromCnpj("service", drafts.service.document, true)}
              hint={detectedClients.service && detectedClients.service === clientId ? "Identificado pela empresa emitente. Confira antes de salvar."
                : "Empresa que emitiu a proposta e contratou o serviço. Se não estiver em Clientes, escolha cadastrar novo."} />
            <ClientSelect data={data} label="Cliente que receberá a montagem *" search="Buscar cliente da montagem"
              placeholder="Selecione onde a montagem será feita" value={assemblyClientId} query={assemblyQuery}
              onQuery={setAssemblyQuery} onChange={setAssemblyClientId}
              draft={drafts.assembly} onDraft={(patch) => editDraft("assembly", patch)} lookup={lookups.assembly}
              onLookup={() => void completeFromCnpj("assembly", drafts.assembly.document, true)}
              hint={detectedClients.assembly && detectedClients.assembly === assemblyClientId ? "Identificado no arquivo. Confira antes de salvar."
                : "Academia ou condomínio onde os equipamentos serão montados e vinculados. O endereço da OS será o deste cliente."} />
          </>}
        </div>
        <div className="section-heading"><h3>Prévia — {previewRows.length} linha(s)</h3>
          <button type="button" className="button secondary" disabled={!!progress} onClick={() => setRows((current) => [...current, ...importRows([emptyRow])])}>Adicionar linha</button>
        </div>
        {!saving && ignoredRows > 0 && <p role="status">{ignoredRows} linha(s) ignoradas por já estarem cadastradas ou repetidas para esta empresa.</p>}
        {previewRows.length > 0 && <div className="table-scroll assembly-table"><table>
          <thead><tr><th>Código</th><th>Descrição no arquivo</th>{mode === "quote" && <th>Qtd.</th>}<th>Montagem / unidade</th><th>Ações</th></tr></thead>
          <tbody>{previewRows.map((row, index) => {
            const existing = catalog.get(supplierEquipmentKey(company, row.code));
            const price = row.price ?? "";
            return <tr key={row.id}>
              <td><input aria-label={`Código, linha ${index + 1}`} required maxLength={100} value={row.code} onChange={(event) => update(row.id, { code: event.target.value, price: undefined })} /></td>
              <td><input aria-label={`Descrição, linha ${index + 1}`} required maxLength={800} value={row.description} onChange={(event) => update(row.id, { description: event.target.value })} /></td>
              {mode === "quote" && <td><input aria-label={`Quantidade, linha ${index + 1}`} required type="number" min="1" max="10000" value={row.quantity} onChange={(event) => update(row.id, { quantity: event.target.value })} /></td>}
              <td>{mode === "catalog"
                ? <input aria-label={`Preço da montagem, linha ${index + 1}`} inputMode="decimal" required placeholder="Ex.: 150,00" value={price} onChange={(event) => update(row.id, { price: event.target.value })} />
                : existing?.assemblyPrice ? <span title={existing.name}>{currency(existing.assemblyPrice)}</span>
                  : <strong>{!company ? "Selecione a empresa emitente" : existing ? "Sem preço de montagem no cadastro" : "Não cadastrado para esta empresa"}</strong>}</td>
              <td><button type="button" className="text-button" aria-label={`Remover linha ${index + 1}`} onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}>Remover</button></td>
            </tr>;
          })}</tbody>
        </table></div>}
        <p>{mode === "catalog" ? "Informe apenas o preço unitário da montagem. A quantidade do arquivo é ignorada, e equipamentos já cadastrados para a empresa não serão alterados."
          : "O orçamento usa a descrição e o preço de montagem do cadastro, multiplicado pela quantidade. Ao aprovar, os equipamentos são vinculados ao cliente; a OS só pode ser gerada após a aprovação."}</p>
      </fieldset>
      <footer className="modal-footer">
        <button type="button" className="button secondary" disabled={!!progress || saving} onClick={onClose}>Cancelar</button>
        <button className="button primary" disabled={!!progress || saving || !visibleRows.length}>{mode === "catalog" ? "Salvar equipamentos" : "Criar orçamento em rascunho"}</button>
      </footer>
    </form>
  </Modal>;
}
