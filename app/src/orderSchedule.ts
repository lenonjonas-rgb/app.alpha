import { shiftDay, type Order } from "./domain";

type Scheduled = Pick<Order, "date" | "time" | "duration"> & { details?: { days?: number } };

export function orderDays(order: { details?: { days?: number } }) {
  return Math.max(1, order.details?.days ?? 1);
}

export function orderLastDay(order: Scheduled) {
  return shiftDay(order.date, orderDays(order) - 1);
}

export function orderCoversDay(order: Scheduled, day: string) {
  return order.date <= day && day <= orderLastDay(order);
}

/** Um período por dia de serviço: o 1º é a OS original, os demais são réplicas na agenda. */
export function orderOccurrences(order: Scheduled) {
  return Array.from({ length: orderDays(order) }, (_, index) => {
    const date = shiftDay(order.date, index);
    const start = new Date(`${date}T${order.time}`).getTime();
    return { index, date, start, end: start + order.duration * 60000 };
  });
}

export function schedulesOverlap(first: Scheduled, second: Scheduled) {
  const others = orderOccurrences(second);
  return orderOccurrences(first).some((slot) => others.some((other) => slot.start < other.end && other.start < slot.end));
}

function timeText(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
}

export function orderDurationText(order: Pick<Order, "duration"> & { details?: { days?: number } }) {
  const days = orderDays(order);
  return days > 1 ? `${days} dias · ${timeText(order.duration)} por dia` : timeText(order.duration);
}

export type OrderDurationUnit = "minutos" | "horas" | "dias";

/** Converte os campos do formulário em minutos por dia e quantidade de dias. */
export function orderDurationFromForm(form: FormData) {
  const unit = String(form.get("durationUnit") ?? "minutos") as OrderDurationUnit;
  const amount = Number(String(form.get("durationAmount") ?? "").replace(",", "."));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Informe a duração da OS.");
  if (unit === "dias") {
    const days = amount;
    const dailyHours = Number(String(form.get("dailyHours") ?? "").replace(",", "."));
    if (!Number.isInteger(days) || days > 60) throw new Error("Informe de 1 a 60 dias inteiros.");
    if (!Number.isFinite(dailyHours) || dailyHours < 0.25 || dailyHours > 24) throw new Error("Informe as horas por dia (de 0,25 a 24).");
    return { duration: Math.round(dailyHours * 60), days };
  }
  const duration = Math.round(unit === "horas" ? amount * 60 : amount);
  if (duration < 15 || duration > 1440)
    throw new Error("A duração deve ficar entre 15 minutos e 24 horas. Para mais tempo, use a opção dias.");
  return { duration, days: 1 };
}
