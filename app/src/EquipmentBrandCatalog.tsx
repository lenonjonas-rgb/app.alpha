import { useState } from "react";
import { AssemblyImportPanel } from "./AssemblyImportPanel";
import { Modal } from "./components";
import { currency, makeId } from "./domain";
import type { Database, EquipmentBrand, EquipmentModel } from "./domain";
import { assemblyPriceCents, proposalIssuers } from "./assemblyImport";
import { bulkUpdateCatalogEquipment, catalogRows, issuerNames, saveCatalogEquipment, saveEquipmentBrand, saveEquipmentModel } from "./equipmentCatalogData";
import type { CatalogBulkChanges } from "./equipmentCatalogData";
import { detectEquipmentCategory, equipmentCategories } from "./equipmentCategories";
import { errorMessage } from "./useDatabase";

type Commit = (update: (data: Database) => Database) => void | Promise<void>;
type Draft = EquipmentModel & { brandName: string; price: string };

const categoryLabels = new Map(equipmentCategories.map((item) => [item.value, item.label]));

export function EquipmentBrandCatalog({ data, commit, query = "" }: { data: Database; commit: Commit; query?: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [brandsOpen, setBrandsOpen] = useState(false);
  const [archived, setArchived] = useState(false);
  const [brandFilter, setBrandFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("*");
  const [error, setError] = useState("");
  const rows = catalogRows(data, query, archived, { brandId: brandFilter, category: categoryFilter });
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const selectedRows = rows.filter((row) => selected.includes(row.model.id));
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const issuers = issuerNames(data);
  const catalogIssuers = proposalIssuers(data);
  async function act(update: (current: Database) => Database) {
    try { await commit(update); setError(""); return true; }
    catch (cause) { setError(errorMessage(cause)); return false; }
  }
  const edit = (model?: EquipmentModel) => {
    setError("");
    const base = model ?? { id: makeId(), brandId: "", name: "", line: "", category: "", notes: "", archived: false, code: "", supplier: "" };
    setDraft({ ...base, brandName: data.equipmentBrands.find((item) => item.id === base.brandId)?.name ?? "",
      price: base.assemblyPrice ? (base.assemblyPrice / 100).toFixed(2).replace(".", ",") : "" });
  };
  return <section className="equipment-brand-catalog">
    <div className="section-heading">
      <div>
        <h2>Cadastro de equipamentos</h2>
        <p>{data.equipmentModels.length} equipamento(s) cadastrado(s). Cadastros manuais e importados pela proposta ficam juntos. Para vincular a um cliente, abra o cadastro do cliente.</p>
      </div>
      <div className="row-actions">
        <button className="button primary" onClick={() => edit()}>Novo equipamento</button>
        <AssemblyImportPanel data={data} commit={commit} mode="catalog" />
        <button className="button secondary" onClick={() => { setError(""); setBrandsOpen(true); }}>Marcas</button>
      </div>
    </div>
    {error && !draft && !brandsOpen && !bulkOpen && <p className="error-message" role="alert">{error}</p>}
    <div className="toolbar-filters">
      <select aria-label="Filtrar por marca" value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
        <option value="">Todas as marcas</option>
        {data.equipmentBrands.filter((brand) => data.equipmentModels.some((model) => model.brandId === brand.id))
          .toSorted((a, b) => a.name.localeCompare(b.name, "pt-BR"))
          .map((brand) => <option key={brand.id} value={brand.id}>{brand.name}{brand.archived ? " (arquivada)" : ""}</option>)}
      </select>
      <select aria-label="Filtrar por categoria" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
        <option value="*">Todas as categorias</option>
        {[...new Set(data.equipmentModels.map((model) => model.category))]
          .map((value) => ({ value, label: value ? categoryLabels.get(value) ?? value : "Sem categoria" }))
          .toSorted((a, b) => a.label.localeCompare(b.label, "pt-BR"))
          .map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
      {(brandFilter || categoryFilter !== "*") &&
        <button className="text-button" onClick={() => { setBrandFilter(""); setCategoryFilter("*"); }}>Limpar filtros</button>}
      <label className="checkbox-field"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} />Mostrar arquivados</label>
    </div>
    {rows.length ? <><p>{rows.length} equipamento(s) exibido(s).</p>
    {selectedRows.length > 0 && <div className="row-actions">
      <strong>{selectedRows.length} selecionado(s)</strong>
      <button className="button primary" onClick={() => { setError(""); setBulkOpen(true); }}>Alterar em massa</button>
      <button className="text-button" onClick={() => setSelected([])}>Limpar seleção</button>
    </div>}
    <div className="table-scroll"><table aria-label="Cadastro de equipamentos">
      <thead><tr>
        <th><input type="checkbox" aria-label="Selecionar todos os equipamentos exibidos" checked={allSelected}
          onChange={(event) => setSelected(event.target.checked ? rows.map((row) => row.model.id) : [])} /></th>
        <th>Código</th><th>Equipamento</th><th>Marca / linha</th><th>Categoria</th><th>Fornecedor</th><th>Montagem / unidade</th><th>Ações</th></tr></thead>
      <tbody>{rows.map(({ model, brand, brandArchived, supplier }) => <tr key={model.id}>
        <td><input type="checkbox" aria-label={`Selecionar ${model.name}`} checked={selected.includes(model.id)}
          onChange={(event) => setSelected((current) => event.target.checked ? [...current, model.id] : current.filter((id) => id !== model.id))} /></td>
        <td className="equipment-code">{model.code || "—"}</td>
        <td><button className="record-link" onClick={() => edit(model)}><strong>{model.name}</strong></button></td>
        <td>{brand}{brandArchived ? " (marca arquivada)" : ""}{model.line ? ` · ${model.line}` : ""}</td>
        <td>{categoryLabels.get(model.category) ?? (model.category || "—")}</td>
        <td>{supplier || "—"}</td>
        <td>{model.assemblyPrice ? currency(model.assemblyPrice) : "—"}</td>
        <td><div className="row-actions">
          <button className="text-button" aria-label={`Editar ${model.name}`} onClick={() => edit(model)}>Editar</button>
          {!brandArchived && <button className="text-button" aria-label={`${model.archived ? "Restaurar" : "Arquivar"} ${model.name}`}
            onClick={() => void act((current) => saveEquipmentModel(current, { ...model, archived: !model.archived }))}>{model.archived ? "Restaurar" : "Arquivar"}</button>}
        </div></td>
      </tr>)}</tbody>
    </table></div></> : <p>{data.equipmentModels.length ? "Nenhum equipamento encontrado." : "Nenhum equipamento cadastrado. Use \"Novo equipamento\" ou importe uma proposta."}</p>}
    {draft && <Modal title={data.equipmentModels.some((item) => item.id === draft.id) ? "Editar equipamento" : "Novo equipamento"} onClose={() => setDraft(null)}>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const { brandName, price, ...model } = draft;
        const assemblyPrice = price.trim() ? assemblyPriceCents(price) : undefined;
        if (assemblyPrice === null) { setError("Preço de montagem inválido. Use, por exemplo, 150,00."); return; }
        const record = { ...model, code: model.code?.trim() ?? "", assemblyPrice };
        if (await act((current) => saveCatalogEquipment(current, record, brandName))) setDraft(null);
      }}>
        <div className="modal-body form-grid">
          {error && <p className="error-message full" role="alert">{error}</p>}
          <label className="field full">Nome / descrição *<input autoFocus required maxLength={800} value={draft.name} onChange={(event) => {
            const name = event.target.value;
            const automatic = !draft.category || draft.category === detectEquipmentCategory(draft.name);
            setDraft({ ...draft, name, category: automatic ? detectEquipmentCategory(name) : draft.category });
          }} /></label>
          <label className="field">Marca *
            <input required maxLength={160} list="equipment-catalog-brands" value={draft.brandName} onChange={(event) => setDraft({ ...draft, brandName: event.target.value })} />
            <datalist id="equipment-catalog-brands">{data.equipmentBrands.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.name} />)}</datalist>
            <small>Escolha uma marca ou digite uma nova.</small>
          </label>
          <label className="field">Linha
            <input aria-label="Linha do modelo" list="equipment-model-lines" maxLength={200} value={draft.line ?? ""} onChange={(event) => setDraft({ ...draft, line: event.target.value })} />
            <datalist id="equipment-model-lines">{[...new Set(data.equipmentModels.map((item) => item.line).filter(Boolean))].map((line) => <option key={line} value={line} />)}</datalist>
          </label>
          <label className="field">Código do fornecedor<input maxLength={100} value={draft.code ?? ""} onChange={(event) => setDraft({ ...draft, code: event.target.value })} /></label>
          <label className="field">Fornecedor
            <select value={draft.supplier ?? ""} onChange={(event) => setDraft({ ...draft, supplier: event.target.value })}>
              <option value="">Não informado</option>
              {draft.supplier && !catalogIssuers.some((item) => item.value === draft.supplier) &&
                <option value={draft.supplier}>{issuers.get(draft.supplier) ?? "Empresa indisponível"} (fora da lista permitida)</option>}
              {catalogIssuers.map((item) => <option key={item.value} value={item.value}>{item.name} ({item.kind})</option>)}
            </select>
          </label>
          <label className="field">Preço de montagem / unidade<input inputMode="decimal" placeholder="Ex.: 150,00" value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} /></label>
          <label className="field">Categoria
            <select aria-label="Categoria do equipamento" value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
              <option value="">Selecione</option>
              {draft.category && !equipmentCategories.some((item) => item.value === draft.category) &&
                <option value={draft.category}>{draft.category} (categoria atual)</option>}
              {equipmentCategories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <small>{draft.category && draft.category === detectEquipmentCategory(draft.name)
              ? "Identificada pelo nome. Altere se necessário." : "Escolhida automaticamente pelo nome quando reconhecida."}</small>
          </label>
          <label className="field full">Questionário padrão do equipamento
            <select aria-label="Questionário padrão do equipamento" value={draft.questionnaireId ?? ""} onChange={(event) => setDraft({ ...draft, questionnaireId: event.target.value })}>
              <option value="">Sem padrão do modelo</option>
              {draft.questionnaireId && !data.questionnaires.some((item) => item.id === draft.questionnaireId && !item.archived && item.display.equipment) &&
                <option value={draft.questionnaireId} disabled>Questionário indisponível — selecione outro</option>}
              {data.questionnaires.filter((item) => !item.archived && item.display.equipment).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
            <small>Aplicado automaticamente ao selecionar uma unidade deste modelo na OS. Pode ser trocado somente naquela tarefa.</small>
          </label>
          <label className="field full">Observações<textarea maxLength={3000} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
        </div>
        <footer className="modal-footer"><button type="button" className="button secondary" onClick={() => setDraft(null)}>Cancelar</button><button className="button primary">Salvar equipamento</button></footer>
      </form>
    </Modal>}
    {brandsOpen && <BrandsDialog data={data} act={act} error={error} onClose={() => setBrandsOpen(false)} />}
    {bulkOpen && <BulkEditDialog data={data} count={selectedRows.length} error={error} onClose={() => setBulkOpen(false)}
      onSubmit={async (changes) => {
        const ids = selectedRows.map((row) => row.model.id);
        if (await act((current) => bulkUpdateCatalogEquipment(current, ids, changes))) { setBulkOpen(false); setSelected([]); }
      }} />}
  </section>;
}

function BulkEditDialog({ data, count, error, onClose, onSubmit }: {
  data: Database; count: number; error: string; onClose: () => void; onSubmit: (changes: CatalogBulkChanges) => Promise<void>;
}) {
  const keep = "__keep__";
  const [brandName, setBrandName] = useState("");
  const [supplier, setSupplier] = useState(keep);
  const [category, setCategory] = useState(keep);
  const [localError, setLocalError] = useState("");
  return <Modal title={`Alterar ${count} equipamento(s)`} onClose={onClose}>
    <form onSubmit={async (event) => {
      event.preventDefault();
      const changes: CatalogBulkChanges = {
        ...(brandName.trim() ? { brandName: brandName.trim() } : {}),
        ...(supplier !== keep ? { supplier } : {}),
        ...(category !== keep ? { category } : {}),
      };
      if (!Object.keys(changes).length) { setLocalError("Escolha a marca, o fornecedor ou a categoria para alterar."); return; }
      setLocalError("");
      await onSubmit(changes);
    }}>
      <div className="modal-body form-grid">
        {(localError || error) && <p className="error-message full" role="alert">{localError || error}</p>}
        <p className="full">Deixe em branco ou em "Não alterar" o que deve continuar como está em cada equipamento.</p>
        <label className="field full">Marca
          <input aria-label="Nova marca" maxLength={160} list="equipment-bulk-brands" placeholder="Não alterar" value={brandName}
            onChange={(event) => setBrandName(event.target.value)} />
          <datalist id="equipment-bulk-brands">{data.equipmentBrands.filter((item) => !item.archived).map((item) => <option key={item.id} value={item.name} />)}</datalist>
          <small>Escolha uma marca ou digite uma nova.</small>
        </label>
        <label className="field">Fornecedor
          <select aria-label="Novo fornecedor" value={supplier} onChange={(event) => setSupplier(event.target.value)}>
            <option value={keep}>Não alterar</option>
            <option value="">Remover fornecedor</option>
            {proposalIssuers(data).map((item) => <option key={item.value} value={item.value}>{item.name} ({item.kind})</option>)}
          </select>
        </label>
        <label className="field">Categoria
          <select aria-label="Nova categoria" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value={keep}>Não alterar</option>
            {equipmentCategories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <footer className="modal-footer"><button type="button" className="button secondary" onClick={onClose}>Cancelar</button>
        <button className="button primary">Aplicar a {count} equipamento(s)</button></footer>
    </form>
  </Modal>;
}

function BrandsDialog({ data, act, error, onClose }: {
  data: Database; act: (update: (current: Database) => Database) => Promise<boolean>; error: string; onClose: () => void;
}) {
  const [draft, setDraft] = useState<EquipmentBrand | null>(null);
  return <Modal title="Marcas de equipamentos" onClose={onClose}>
    <div className="modal-body">
      {error && <p className="error-message" role="alert">{error}</p>}
      {draft ? <form onSubmit={async (event) => {
        event.preventDefault();
        if (await act((current) => saveEquipmentBrand(current, draft))) setDraft(null);
      }}>
        <label className="field">Nome da marca *<input autoFocus required maxLength={160} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
        <div className="row-actions"><button type="button" className="button secondary" onClick={() => setDraft(null)}>Cancelar</button><button className="button primary">Salvar marca</button></div>
      </form> : <>
        <button className="button secondary" onClick={() => setDraft({ id: makeId(), name: "", archived: false })}>Nova marca</button>
        <div className="table-scroll"><table>
          <thead><tr><th>Marca</th><th>Equipamentos</th><th>Ações</th></tr></thead>
          <tbody>{data.equipmentBrands.toSorted((a, b) => a.name.localeCompare(b.name, "pt-BR")).map((brand) => <tr key={brand.id}>
            <td>{brand.name}{brand.archived ? " (arquivada)" : ""}</td>
            <td>{data.equipmentModels.filter((model) => model.brandId === brand.id).length}</td>
            <td><div className="row-actions">
              <button className="text-button" aria-label={`Editar marca ${brand.name}`} onClick={() => setDraft({ ...brand })}>Editar</button>
              <button className="text-button" aria-label={`${brand.archived ? "Restaurar" : "Arquivar"} marca ${brand.name}`}
                onClick={() => void act((current) => saveEquipmentBrand(current, { ...brand, archived: !brand.archived }))}>{brand.archived ? "Restaurar" : "Arquivar"}</button>
            </div></td>
          </tr>)}</tbody>
        </table></div>
      </>}
    </div>
  </Modal>;
}
