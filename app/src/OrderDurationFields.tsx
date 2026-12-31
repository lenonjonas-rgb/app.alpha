import { useState } from "react";
import type { Order } from "./domain";
import { orderDays, type OrderDurationUnit } from "./orderSchedule";

type Unit = OrderDurationUnit;

function initialUnit(order?: Order): Unit {
  if (!order) return "horas";
  if (orderDays(order) > 1) return "dias";
  return order.duration % 60 === 0 ? "horas" : "minutos";
}

export function OrderDurationFields({ order }: { order?: Order }) {
  const [unit, setUnit] = useState<Unit>(() => initialUnit(order));
  const duration = order?.duration ?? 60;
  const days = order ? orderDays(order) : 1;
  const [amount, setAmount] = useState(() => String(unit === "dias" ? days : unit === "horas" ? duration / 60 : duration));
  function changeUnit(next: Unit) {
    // A restauração do rascunho dispara "change" mesmo sem troca; não apagar o valor digitado.
    if (next === unit) return;
    setAmount(next === "dias" ? "2" : next === "horas" ? String(Math.max(0.25, duration / 60)) : String(duration));
    setUnit(next);
  }
  return (
    <>
      <div className="field">
        Duração *
        <div className="inline-fields">
          <input type="number" name="durationAmount" aria-label="Duração" value={amount} onChange={(event) => setAmount(event.target.value)}
            min={unit === "minutos" ? 15 : unit === "horas" ? 0.25 : 1}
            max={unit === "minutos" ? 1440 : unit === "horas" ? 24 : 60}
            step={unit === "minutos" ? 15 : unit === "horas" ? 0.25 : 1} required />
          <select name="durationUnit" aria-label="Unidade da duração" value={unit} onChange={(event) => changeUnit(event.target.value as Unit)}>
            <option value="minutos">minutos</option>
            <option value="horas">horas</option>
            <option value="dias">dias</option>
          </select>
        </div>
      </div>
      {unit === "dias" && (
        <label className="field">
          Horas por dia *
          <input type="number" name="dailyHours" min="0.25" max="24" step="0.25" defaultValue={days > 1 ? duration / 60 : 8} required />
          <small>A OS aparece na agenda em cada um desses dias, no mesmo horário.</small>
        </label>
      )}
    </>
  );
}
