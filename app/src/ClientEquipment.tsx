import { useState } from "react";
import { Modal } from "./components";
import { displayDate, equipmentDisplayCode, equipmentExtraCode, getOrderDetails } from "./domain";
import type { Client, Database } from "./domain";
import { clientEquipmentHistory, linkClientEquipment, unlinkClientEquipment } from "./equipmentCatalogData";
import { EquipmentFileLink } from "./EquipmentFileLink";
import { printEquipmentLabels } from "./equipmentLabels";
import { questionAnswerText } from "./questionnaireAnswers";
import { errorMessage } from "./useDatabase";

export function ClientEquipment({ client, data, commit, companyId, onClose, onEdit, onEditUnit, onCreateTask, onOpenOrder }: {
  client: Client;
  data: Database;
  commit: (update: (current: Database) => Database) => void | Promise<void>;
  /** Empresa na nuvem; sem ela (modo local) não há página pública para o QR code. */
  companyId?: string | null;
  onClose: () => void;
  onEdit: () => void;
  onEditUnit?: (equipmentId: string) => void;
  onCreateTask: (equipmentId: string) => void;
  onOpenOrder: (orderId: string) => void;
}) {
  const [linking, setLinking] = useState(false);
  const [linkMode, setLinkMode] = useState<"catalog" | "file">("catalog");
  const [brandId, setBrandId] = useState("");
  const [line, setLine] = useState("");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [historyId, setHistoryId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(0);
  const saving = pending > 0;
  const [showUnlinked, setShowUnlinked] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const units = data.equipment.filter((item) => item.clientId === client.id && !item.unlinked);
  const unlinked = data.equipment.filter((item) => item.clientId === client.id && item.unlinked);
  const selectedUnits = units.filter((unit) => selected.includes(unit.id));
  const models = data.equipmentModels.filter((model) => model.brandId === brandId && !model.archived &&
    data.equipmentBrands.some((brand) => brand.id === brandId && !brand.archived));
  const lines = [...new Set(models.map((model) => model.line ?? ""))].sort();
  const equipment = [...units, ...unlinked].find((item) => item.id === historyId);
  const history = equipment ? clientEquipmentHistory(data, client.id, equipment.id) : [];
  // Saves are queued by useDatabase, so several actions may run in sequence without waiting.
  async function save(update: (current: Database) => Database, message: string) {
    setError(""); setNotice("Salvando…"); setPending((count) => count + 1);
    try { await commit(update); setNotice(message); return true; }
    catch (cause) { setNotice(""); setError(errorMessage(cause)); return false; }
    finally { setPending((count) => count - 1); }
  }
  function unlink(ids: string[]) {
    const chosen = units.filter((unit) => ids.includes(unit.id));
    if (!chosen.length) return;
    const label = chosen.length === 1 ? `${chosen[0].name} (${equipmentDisplayCode(chosen[0])})` : `${chosen.length} equipamentos`;
    if (!window.confirm(`Desvincular ${label} deste cliente? O histórico será mantido.`)) return;
    try { unlinkClientEquipment(data, client.id, ids); } catch (cause) { setNotice(""); setError(errorMessage(cause)); return; }
    setSelected((current) => current.filter((id) => !ids.includes(id)));
    void save((current) => unlinkClientEquipment(current, client.id, ids),
      chosen.length === 1 ? "Equipamento desvinculado. O histórico foi mantido." : `${chosen.length} equipamentos desvinculados. O histórico foi mantido.`);
  }
  async function printLabels(chosen: typeof units) {
    if (!companyId || !chosen.length) return;
    setError(""); setNotice("");
    try {
      await printEquipmentLabels(chosen, { origin: location.origin, companyId, company: data.settings.company,
        client: client.name, logo: data.settings.logo, phone: data.settings.phone });
    } catch (cause) { setError(errorMessage(cause)); }
  }
  return <Modal title={`Cadastro do cliente · ${client.name}`} onClose={onClose} wide>
    <div className="modal-body client-equipment">
      <section>
        <h3>{client.name}</h3>
        <p>{client.document || "Documento não informado"}</p>
        <p>{client.address || "Endereço não informado"}</p>
        <p>{[client.phone, client.email].filter(Boolean).join(" · ")}</p>
      </section>
      <div className="row-actions">
        <button className="button secondary" onClick={onEdit}>Editar dados do cliente</button>
        <button className="button primary" disabled={!client.active || saving} onClick={() => { setLinking(!linking); setError(""); setNotice(""); }}>Vincular equipamento</button>
      </div>
      {(error || notice) && <div className="client-equipment-status">
        {error && <p role="alert" className="error-message">{error}</p>}
        {notice && <p role="status">{notice}</p>}
      </div>}
      {linking && <div className="row-actions" role="group" aria-label="Forma de vincular">
        <button type="button" className={`button ${linkMode === "catalog" ? "primary" : "secondary"}`} aria-pressed={linkMode === "catalog"}
          disabled={saving} onClick={() => setLinkMode("catalog")}>Escolher no catálogo</button>
        <button type="button" className={`button ${linkMode === "file" ? "primary" : "secondary"}`} aria-pressed={linkMode === "file"}
          disabled={saving} onClick={() => setLinkMode("file")}>Importar de arquivo (PDF)</button>
      </div>}
      {linking && linkMode === "file" && <EquipmentFileLink data={data} saving={saving} onCancel={() => setLinking(false)}
        onLink={async (links) => {
          const saved = await save((current) => linkClientEquipment(current, client.id, links),
            `${links.reduce((sum, item) => sum + item.quantity, 0)} equipamento(s) vinculado(s), cada um com um código único.`);
          if (saved) setLinking(false);
          return saved;
        }} />}
      {linking && linkMode === "catalog" && <form className="equipment-link-form" onSubmit={async (event) => {
        event.preventDefault();
        if (saving) return;
        const selections = Object.entries(quantities).map(([modelId, quantity]) => ({ modelId, quantity }));
        if (!selections.length) { setNotice(""); setError("Selecione pelo menos um equipamento e informe a quantidade."); return; }
        if (await save((current) => linkClientEquipment(current, client.id, selections),
          `${selections.reduce((sum, item) => sum + item.quantity, 0)} equipamento(s) vinculado(s), cada um com um código único.`)) {
          setQuantities({}); setLinking(false);
        }
      }}>
        <fieldset className="equipment-link-fields" disabled={saving}>
        <h3>Vincular equipamentos do catálogo</h3>
        <p>Escolha marca e linha, selecione os modelos e informe as quantidades. Cada unidade aparecerá separadamente na lista. O mesmo modelo pode ser utilizado em vários clientes.</p>
        <div className="form-grid">
          <label className="field">Marca para vincular *
            <select required value={brandId} onChange={(event) => { setBrandId(event.target.value); setLine(""); setQuantities({}); }}>
              <option value="">Selecione uma marca</option>
              {data.equipmentBrands.filter((brand) => !brand.archived).map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
            </select>
          </label>
          <label className="field">Linha para vincular *
            <select required value={line} onChange={(event) => { setLine(event.target.value); setQuantities({}); }}>
              <option value="">Selecione uma linha</option>
              {lines.map((value) => <option key={value} value={JSON.stringify(value)}>{value || "Sem linha cadastrada"}</option>)}
            </select>
          </label>
        </div>
        <div className="table-scroll"><table>
          <thead><tr><th>Selecionar</th><th>Código</th><th>Equipamento</th><th>Categoria</th><th>Quantidade</th></tr></thead>
          <tbody>{models.filter((model) => line && JSON.stringify(model.line ?? "") === line).map((model) => <tr key={model.id}>
            <td><input type="checkbox" aria-label={`Selecionar ${model.name}`} checked={model.id in quantities}
              onChange={(event) => {
                if (event.target.checked) setQuantities((current) => ({ ...current, [model.id]: 1 }));
                else setQuantities((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== model.id)));
              }} /></td>
            <td>{model.code || "—"}</td><td>{model.name}</td><td>{model.category || "—"}</td>
            <td><input type="number" aria-label={`Quantidade de ${model.name}`} min={1} max={10000} step={1}
              required disabled={!(model.id in quantities)} value={quantities[model.id] ?? 1}
              onChange={(event) => setQuantities((current) => ({ ...current, [model.id]: Number(event.target.value) }))} /></td>
          </tr>)}</tbody>
        </table></div>
        {!models.length && <p>Cadastre modelos ativos desta marca em Equipamentos.</p>}
        <div className="row-actions">
          <button type="button" className="button secondary" onClick={() => setLinking(false)}>Cancelar vínculo</button>
          <button className="button primary">{saving ? "Salvando…" : "Confirmar vínculo"}</button>
        </div>
        </fieldset>
      </form>}
      <section>
        <h3>Equipamentos vinculados · {units.length} unidade(s)</h3>
        <p>O código identifica a unidade no cliente. Vincule a unidade à tarefa para registrar o atendimento no histórico correto.</p>
        {!!unlinked.length && <label className="checkbox-field"><input type="checkbox" checked={showUnlinked}
          onChange={(event) => setShowUnlinked(event.target.checked)} /> Mostrar desvinculados</label>}
        {units.length > 0 && <div className="row-actions">
          <button type="button" className="button secondary" disabled={!selectedUnits.length}
            onClick={() => unlink(selectedUnits.map((unit) => unit.id))}>Desvincular selecionados ({selectedUnits.length})</button>
          {companyId && <button type="button" className="button secondary"
            onClick={() => void printLabels(selectedUnits.length ? selectedUnits : units)}>
            Imprimir etiquetas QR ({selectedUnits.length || units.length})</button>}
        </div>}
        {units.length > 0 && companyId && <p>Cada etiqueta QR abre, pela câmera do celular, o histórico de manutenção do equipamento; o usuário da academia também abre chamados por ela.</p>}
        <div className="table-scroll"><table>
          <thead><tr>
            <th>{units.length > 0 && <input type="checkbox" aria-label="Selecionar todos os equipamentos vinculados"
              checked={selectedUnits.length === units.length}
              onChange={(event) => setSelected(event.target.checked ? units.map((unit) => unit.id) : [])} />}</th>
            <th>Código / identificação</th><th>Marca</th><th>Linha</th><th>Equipamento</th><th>Ações</th>
          </tr></thead>
          <tbody>{(showUnlinked ? [...units, ...unlinked] : units).map((unit) => <tr key={unit.id}>
            <td>{!unit.unlinked && <input type="checkbox" aria-label={`Selecionar ${equipmentDisplayCode(unit)}`}
              checked={selected.includes(unit.id)}
              onChange={(event) => setSelected((current) => event.target.checked ? [...current, unit.id] : current.filter((id) => id !== unit.id))} />}</td>
            <td className="equipment-code">{equipmentDisplayCode(unit)}{equipmentExtraCode(unit) && <><br /><small>{equipmentExtraCode(unit)}</small></>}</td>
            <td>{unit.model?.brand || "Não informada"}</td><td>{unit.model?.line || "Sem linha"}</td><td>{unit.name}{unit.unlinked && " · Desvinculado"}</td>
            <td><div className="row-actions">
              <button className="text-button" aria-label={`Histórico de ${equipmentDisplayCode(unit)}`} onClick={() => setHistoryId(unit.id)}>Histórico</button>
              {!unit.unlinked && <>
                {onEditUnit && <button className="text-button" aria-label={`Editar ${equipmentDisplayCode(unit)}`} onClick={() => onEditUnit(unit.id)}>Editar</button>}
                {companyId && <button className="text-button" aria-label={`Etiqueta QR de ${equipmentDisplayCode(unit)}`} onClick={() => void printLabels([unit])}>Etiqueta QR</button>}
                <button className="text-button" aria-label={`Criar tarefa para ${equipmentDisplayCode(unit)}`} onClick={() => onCreateTask(unit.id)} disabled={!client.active}>Criar tarefa</button>
                <button className="text-button" aria-label={`Desvincular ${equipmentDisplayCode(unit)}`} onClick={() => unlink([unit.id])}>Desvincular</button>
              </>}
            </div></td>
          </tr>)}</tbody>
        </table></div>
        {!units.length && <p>Nenhum equipamento vinculado a este cliente.</p>}
      </section>
      {equipment && <section aria-label="Histórico do equipamento" className="equipment-history">
        <h3>Histórico · {equipment.name} · {equipmentDisplayCode(equipment)}</h3>
        <p>São exibidas as tarefas que citam esta unidade como principal ou associada, inclusive as arquivadas. Relatos gerais da tarefa podem abranger outros equipamentos.</p>
        {!history.length && <p>Nenhuma tarefa registrada para este equipamento.</p>}
        {history.map((order) => {
          const details = getOrderDetails(order);
          const lists = details.checklists.filter((checklist) => !checklist.equipmentId || checklist.equipmentId === equipment.id);
          return <article key={order.id}>
            <h4><button className="text-button" onClick={() => onOpenOrder(order.id)}>{order.code} · {order.title}</button></h4>
            <p>{displayDate(order.date)} · {order.time} · {order.technician} · {order.type} · {order.status}{details.archived ? " · Arquivada" : ""}</p>
            <p><strong>Solicitação:</strong> {order.notes || "Não informada."}</p>
            <p className="preserve-lines"><strong>{order.status === "Finalizada" ? "Relato registrado na tarefa finalizada" : "Relato em andamento (tarefa não finalizada)"}:</strong> {details.report || "Nenhuma manutenção descrita no relato."}</p>
            {lists.map((list) => <div key={list.id}>
              <strong>{list.title} · {list.equipmentId ? "Deste equipamento" : "Geral da tarefa"}</strong>
              {list.questions.map((question) => {
                const answer = questionAnswerText(question, details);
                return answer.trim() ? <p key={question.id}>{question.label}: {answer}</p> : null;
              })}
            </div>)}
          </article>;
        })}
      </section>}
    </div>
  </Modal>;
}
