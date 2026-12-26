import { useState } from "react";
import { Plus, Search } from "lucide-react";
import type { Database } from "./domain";
import { total } from "./domain";
import { QuoteTable } from "./QuoteTable";
import { AssemblyImportPanel } from "./AssemblyImportPanel";
import { ListTotals } from "./ListTotals";
import { preferenceToggle } from "./preferences";

export function CommercialProposalsPanel({ data, commit, onCreate, onOpen, onEdit, onGenerateInvoice }: {
  data: Database;
  commit: (update: (data: Database) => Database) => void | Promise<void>;
  onCreate: () => void;
  onOpen: (id: string) => void;
  onEdit: (id: string) => void;
  onGenerateInvoice?: (kind: "nfe" | "nfse", id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("Todos");
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const search = query.trim().toLocaleLowerCase("pt-BR");
  const digits = search.replace(/\D/g, "");
  const quotes = data.quotes
    .filter((quote) => status === "Todos" || quote.status === status)
    .filter((quote) => (!periodFrom || quote.date >= periodFrom) && (!periodTo || quote.date <= periodTo))
    .filter((quote) => {
      const client = data.clients.find((item) => item.id === quote.clientId);
      if (digits.length >= 3 && (client?.document ?? "").replace(/\D/g, "").includes(digits)) return true;
      return [quote.code, client?.name ?? "", client?.document ?? "", client?.email ?? "",
        ...quote.items.map((item) => item.name)]
        .join(" ").toLocaleLowerCase("pt-BR").includes(search);
    })
    .toSorted((first, second) => second.date.localeCompare(first.date) || second.code.localeCompare(first.code));

  return <section className="commercial-proposals-panel">
    <div className="commercial-proposals-heading">
      <div>
        <span className="fiscal-eyebrow">OPERAÇÃO · VENDAS</span>
        <h2>Propostas comerciais</h2>
        <p>Propostas e orçamentos são os mesmos registros. A criação não movimenta estoque nem gera cobrança.</p>
      </div>
      <button type="button" className="button primary" onClick={onCreate}><Plus size={17} />Nova proposta</button>
    </div>
    <AssemblyImportPanel data={data} commit={commit} mode="quote" onOpenQuote={onOpen} />
    <div className="commercial-proposals-toolbar">
      <label className="search-field"><Search size={16} /><input type="search" aria-label="Buscar propostas comerciais"
        placeholder="Pesquisar por nome, e-mail, CPF/CNPJ ou n° da proposta" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <select aria-label="Filtrar situação da proposta" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option>Todos</option><option>Rascunho</option><option>Enviado</option><option>Aprovado</option><option>Recusado</option>
      </select>
      <input type="date" aria-label="Propostas a partir de" value={periodFrom} onChange={(event) => setPeriodFrom(event.target.value)} />
      <input type="date" aria-label="Propostas até" value={periodTo} onChange={(event) => setPeriodTo(event.target.value)} />
      {(query || status !== "Todos" || periodFrom || periodTo) && <button type="button" className="text-button"
        onClick={() => { setQuery(""); setStatus("Todos"); setPeriodFrom(""); setPeriodTo(""); }}>Limpar</button>}
    </div>
    <QuoteTable data={data} quotes={quotes} presentation="proposal" onOpen={onOpen} onEdit={onEdit} onGenerateInvoice={onGenerateInvoice} />
    {preferenceToggle(data.settings.preferences, "propostas.exibirTotais") && quotes.length > 0 &&
      <ListTotals count={quotes.length} amount={quotes.reduce((sum, quote) => sum + total(quote), 0)} />}
  </section>;
}
