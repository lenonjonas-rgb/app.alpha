import { describe, expect, it } from "vitest";
import { demoDatabase, getOrderDetails } from "./domain";
import { technicianAgendaOrders } from "./mobile";

import { orderDurationFromForm, orderDurationText, orderOccurrences, schedulesOverlap } from "./orderSchedule";

function form(values: Record<string, string>) {
  const data = new FormData();
  Object.entries(values).forEach(([key, value]) => data.set(key, value));
  return data;
}

describe("OS de vários dias", () => {
  const base = { date: "2027-01-06", time: "08:00", duration: 480, details: { days: 3 } };

  it("converte minutos, horas e dias do formulário", () => {
    expect(orderDurationFromForm(form({ durationUnit: "minutos", durationAmount: "45" }))).toEqual({ duration: 45, days: 1 });
    expect(orderDurationFromForm(form({ durationUnit: "horas", durationAmount: "1,5" }))).toEqual({ duration: 90, days: 1 });
    expect(orderDurationFromForm(form({ durationUnit: "dias", durationAmount: "3", dailyHours: "8" }))).toEqual({ duration: 480, days: 3 });
    expect(() => orderDurationFromForm(form({ durationUnit: "horas", durationAmount: "30" }))).toThrow("opção dias");
    expect(() => orderDurationFromForm(form({ durationUnit: "dias", durationAmount: "1.5", dailyHours: "8" }))).toThrow("dias inteiros");
  });

  it("gera uma réplica por dia e bloqueia conflito do técnico em qualquer dia", () => {
    expect(orderOccurrences(base).map((slot) => slot.date)).toEqual(["2027-01-06", "2027-01-07", "2027-01-08"]);
    expect(orderDurationText(base)).toBe("3 dias · 8h por dia");
    expect(schedulesOverlap(base, { date: "2027-01-08", time: "15:00", duration: 60 })).toBe(true);
    expect(schedulesOverlap(base, { date: "2027-01-08", time: "16:00", duration: 60 })).toBe(false);
    expect(schedulesOverlap(base, { date: "2027-01-09", time: "09:00", duration: 60 })).toBe(false);
  });

  it("aparece na agenda do técnico em todos os dias do serviço", () => {
    const demo = demoDatabase().orders[0];
    const order = { ...demo, date: base.date, time: base.time, duration: base.duration, status: "Aberta" as const,
      details: { ...getOrderDetails(demo), days: 3 } };
    expect(technicianAgendaOrders([order], "day", "2027-01-07", "2027-01-01")).toHaveLength(1);
    expect(technicianAgendaOrders([order], "day", "2027-01-09", "2027-01-01")).toHaveLength(0);
    expect(technicianAgendaOrders([order], "overdue", "2027-01-08", "2027-01-08")).toHaveLength(0);
  });
});
