import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Settings } from "lucide-react";
import type { Database } from "./domain";
import { preferenceCategories, preferenceText, preferenceToggle, searchPreferences } from "./preferences";
import type { PreferenceField, PreferencePanel, Preferences } from "./preferences";
import { errorMessage } from "./useDatabase";
import "./PreferencesPanel.css";

type Commit = (update: Database | ((current: Database) => Database)) => void | Promise<void>;

export function PreferencesPanel({ data, commit, onSuccess, initialCategory, canEdit }: {
  data: Database; commit: Commit; onSuccess: (message: string) => void; initialCategory?: string; canEdit: boolean;
}) {
  const [categoryId, setCategoryId] = useState(() => preferenceCategories.some((item) => item.id === initialCategory) ? initialCategory! : "empresa");
  const [panelId, setPanelId] = useState("");
  const [query, setQuery] = useState("");
  const category = preferenceCategories.find((item) => item.id === categoryId) ?? preferenceCategories[0];
  const panel = category.panels.find((item) => item.id === panelId);
  const results = searchPreferences(query);
  function choose(nextCategory: string, nextPanel = "") {
    setCategoryId(nextCategory); setPanelId(nextPanel); setQuery("");
    history.replaceState(null, "", `#preferences/${nextCategory}`);
  }
  useEffect(() => {
    function follow() {
      const [view, next] = location.hash.slice(1).split("/");
      if (view === "preferences" && preferenceCategories.some((item) => item.id === next)) {
        setCategoryId(next); setPanelId(""); setQuery("");
      }
    }
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return <div className="preferences">
    <nav className="preferences-menu" aria-label="Categorias de preferências">
      {preferenceCategories.map((item) => <button type="button" key={item.id} className={item.id === category.id ? "active" : ""}
        onClick={() => choose(item.id)}>{item.label}</button>)}
    </nav>
    <div className="preferences-content">
      {panel ? <PreferenceEditor key={panel.id} panel={panel} data={data} commit={commit} onSuccess={onSuccess} canEdit={canEdit}
        onBack={() => setPanelId("")} /> : <>
        <div className="preferences-heading">
          <h2>Escolha uma das opções abaixo</h2>
          <label className="search-field"><Search size={16} /><input type="search" placeholder="Pesquise aqui..." value={query}
            maxLength={100} onChange={(event) => setQuery(event.target.value)} /></label>
        </div>
        {query.trim() ? <div className="preferences-results">
          {results.slice(0, 60).map((result, index) => <button type="button" key={`${result.label}-${index}`}
            onClick={() => choose(result.category.id, result.panel?.id ?? "")}>
            <strong>{result.label}</strong><small>{result.category.label}{result.panel && ` › ${result.panel.title}`}</small></button>)}
          {!results.length && <p>Nenhuma configuração encontrada.</p>}
        </div> : <>
          <h3 className="preferences-category-title">{category.label}</h3>
          {!!category.panels.length && <div className="preferences-cards">
            {category.panels.map((item) => <button type="button" key={item.id} className="preferences-card" onClick={() => setPanelId(item.id)}>
              <Settings size={20} /><span><strong>{item.title}</strong>
                <small>{item.sections.map((section) => section.title).join(" · ")}</small></span><ChevronRight size={16} />
            </button>)}
          </div>}
          {!!category.links.length && <section className="preferences-links">
            <h4>Tabelas e configurações adicionais</h4>
            <ul>{category.links.map((link) => <li key={link.label}>{link.target
              ? <a href={`#${link.target}`}>{link.label}</a>
              : <span>{link.label} <em>em breve</em></span>}</li>)}</ul>
          </section>}
        </>}
      </>}
    </div>
  </div>;
}

function PreferenceEditor({ panel, data, commit, onSuccess, onBack, canEdit }: {
  panel: PreferencePanel; data: Database; commit: Commit; onSuccess: (message: string) => void; onBack: () => void; canEdit: boolean;
}) {
  const saved = data.settings.preferences;
  const [values, setValues] = useState<Preferences>(() => Object.fromEntries(panel.sections.flatMap((section) => section.fields.map((field) =>
    [field.key, field.type === "toggle" ? preferenceToggle(saved, field.key) : preferenceText(saved, field.key)]))));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = Object.entries(values).some(([key, value]) => {
    const field = panel.sections.flatMap((section) => section.fields).find((item) => item.key === key);
    return value !== (field?.type === "toggle" ? preferenceToggle(saved, key) : preferenceText(saved, key));
  });
  async function save() {
    setBusy(true); setError("");
    try {
      await commit((current) => ({ ...current, settings: { ...current.settings, preferences: { ...current.settings.preferences, ...values } } }));
      onSuccess("Preferências salvas.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  const set = (key: string, value: boolean | string) => setValues({ ...values, [key]: value });
  return <section className="preferences-editor">
    <div className="preferences-editor-head">
      <button type="button" className="text-button" onClick={onBack}><ChevronLeft size={16} />Voltar</button>
      <h2>{panel.title}</h2>
    </div>
    <p className="preferences-hint">Opções marcadas como <b>Ativo no Alpha</b> já mudam o funcionamento do sistema. As demais ficam salvas e passam a valer quando o módulo correspondente for ligado.</p>
    {!canEdit && <p className="finance-statement-note">Somente o usuário master (proprietário) pode alterar as preferências.</p>}
    {error && <p className="error-message" role="alert">{error}</p>}
    {panel.sections.map((section) => <fieldset key={section.title} className="preferences-section" disabled={!canEdit || busy}>
      <legend>{section.title}</legend>
      {section.fields.map((field) => <PreferenceInput key={field.key} field={field} value={values[field.key]} onChange={(value) => set(field.key, value)} />)}
    </fieldset>)}
    <footer className="preferences-actions">
      <button type="button" className="button secondary" onClick={onBack}>Cancelar</button>
      <button type="button" className="button primary" disabled={!canEdit || !dirty || busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</button>
    </footer>
  </section>;
}

function PreferenceInput({ field, value, onChange }: { field: PreferenceField; value: boolean | string | undefined; onChange: (value: boolean | string) => void }) {
  const note = field.applied ? <small className="preferences-applied" title={field.applied}>Ativo no Alpha · {field.applied}</small> : null;
  if (field.type === "toggle") return <label className="preferences-toggle">
    <span>{field.label}{note}</span>
    <span className="preferences-switch"><input type="checkbox" role="switch" checked={value === true} onChange={(event) => onChange(event.target.checked)} />
      <i aria-hidden="true" /><b>{value === true ? "Ativado" : "Desativado"}</b></span>
  </label>;
  const text = typeof value === "string" ? value : "";
  return <label className="field preferences-field">{field.label}{note}
    {field.type === "select" ? <select value={text} onChange={(event) => onChange(event.target.value)}>
      {field.options.map((option) => <option key={option}>{option}</option>)}</select>
      : field.type === "textarea" ? <textarea value={text} maxLength={5000} rows={3} placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} />
        : <input type={field.type === "number" ? "number" : "text"} min={field.type === "number" ? 0 : undefined} value={text} maxLength={500}
          placeholder={field.placeholder} onChange={(event) => onChange(event.target.value)} />}
  </label>;
}
