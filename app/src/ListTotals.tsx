import { currency } from "./domain";

/** Rodapé "Exibir totais em listas" das Preferências (quantidade e soma dos registros filtrados). */
export function ListTotals({ count, amount }: { count: number; amount: number }) {
  return <div className="table-footer list-totals" role="status">
    <span>{count} {count === 1 ? "registro" : "registros"}</span>
    <strong>Total {currency(amount)}</strong>
  </div>;
}
