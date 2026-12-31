import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Database } from "./domain";
import { displayDate, orderServiceAddress, orderSituation } from "./domain";
import { Badge } from "./components";
import { orderDays, orderDurationText, orderLastDay } from "./orderSchedule";

export type CalendarAnchor = { id: string; left: number; right: number; top: number; bottom: number };

const width = 320, gap = 8;

export function CalendarHover({ data, anchor }: { data: Database; anchor: CalendarAnchor }) {
  const card = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ left: anchor.right + gap, top: anchor.top, visibility: "hidden" });

  useLayoutEffect(() => {
    const height = card.current?.offsetHeight ?? 0;
    const left = anchor.right + gap + width <= window.innerWidth - gap
      ? anchor.right + gap
      : Math.max(gap, anchor.left - gap - width);
    const top = Math.max(gap, Math.min(anchor.top, window.innerHeight - height - gap));
    setStyle({ left, top });
  }, [anchor]);

  const order = data.orders.find((item) => item.id === anchor.id);
  if (!order) return null;
  const client = data.clients.find((item) => item.id === order.clientId);
  const address = client ? orderServiceAddress(order, client) : "";
  return (
    <div ref={card} className="calendar-hover" role="tooltip" style={style}>
      <header>
        <strong>{order.code}</strong>
        <Badge value={orderSituation(order)} />
      </header>
      <p className="calendar-hover-title">{order.title}</p>
      <dl>
        <dt>Cliente</dt><dd>{client?.name ?? "Cliente não encontrado"}</dd>
        {client?.phone && <><dt>Telefone</dt><dd>{client.phone}</dd></>}
        {address && <><dt>Endereço</dt><dd>{address}</dd></>}
        <dt>Agenda</dt><dd>{displayDate(order.date)}{orderDays(order) > 1 ? ` a ${displayDate(orderLastDay(order))}` : ""} às {order.time} · {orderDurationText(order)}</dd>
        <dt>Tipo</dt><dd>{order.type} · prioridade {order.priority.toLowerCase()}</dd>
        {order.technician && <><dt>Técnico</dt><dd>{order.technician}</dd></>}
        {order.notes && <><dt>Obs.</dt><dd>{order.notes.length > 140 ? `${order.notes.slice(0, 140)}…` : order.notes}</dd></>}
      </dl>
      {order.status !== "Finalizada" && <small>Arraste para outro dia ou horário para reagendar.</small>}
    </div>
  );
}
