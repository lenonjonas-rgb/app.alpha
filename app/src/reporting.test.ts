import { describe, expect, it } from "vitest";
import {
  demoDatabase,
  orderDetailsSchema,
  validateDatabase,
} from "./domain";
import {
  csvContent,
  defaultReportFilters,
  filterExpenses,
  filterOrders,
  hoursOrders,
  monitoringRows,
  questionnaireRows,
  summarizeOrders,
} from "./reporting";
import { clientMunicipality, clientReportOptions, defaultClientReportFilters, matchesClientCategory, summarizeClients } from "./clientReporting";

describe("report calculations", () => {
  it("counts clients without service orders and combines the city, category and status filters", () => {
    const data = demoDatabase();
    const client = data.clients[0];
    const clients = [
      { ...client, group: "Revendedor", city: "São José", state: "SC", active: true },
      { ...client, id: "inactive", group: "Revendedor", address: "Rua 1 · Centro · SAO JOSE - SC · CEP 88100000", active: false },
      { ...client, id: "other-state", group: "Revendedor", city: "São José", state: "SP", active: true },
      { ...client, id: "unknown-city", group: "Academias", address: "Rua 2, 50", active: true },
    ];
    const filters = defaultClientReportFilters();
    expect(summarizeClients(clients, filters, "Cidade")).toMatchObject({
      total: 4, active: 3, inactive: 1, rows: [
        { label: "São José - SC", total: 2, active: 1, inactive: 1 },
        { label: "São José - SP", total: 1 },
        { label: "Sem cidade informada", total: 1 },
      ],
    });
    const city = clientReportOptions(clients, "Cidade").find(({ label }) => label === "São José - SC")!.key;
    const group = clientReportOptions(clients, "Categoria").find(({ label }) => label === "Revendedor")!.key;
    expect(clients.filter((item) => matchesClientCategory(item, group))).toHaveLength(3);
    expect(summarizeClients(clients, { city, group, status: "Inativo" }, "Categoria")).toEqual({
      total: 1, active: 0, inactive: 1,
      rows: [{ label: "Revendedor", total: 1, active: 0, inactive: 1 }],
    });
    expect(summarizeClients(clients, filters, "Situação").rows.map(({ label, total }) => [label, total]))
      .toEqual([["Ativo", 3], ["Inativo", 1]]);
  });

  it("persists the explicit municipality and does not infer a city from unstructured addresses", () => {
    const data = demoDatabase();
    const [client, ...others] = data.clients;
    const address = "Rua 1 · São José - SC · CEP 88100000";
    expect(clientMunicipality({ address })).toEqual({ city: "São José", state: "SC" });
    expect(clientMunicipality({ address: "Rua 1, 50" })).toEqual({ city: "", state: "" });
    const validated = validateDatabase({
      ...data, clients: [{ ...client, address, city: "Itajaí", state: "sc" }, ...others],
    });
    expect(clientMunicipality(validated.clients[0])).toEqual({ city: "Itajaí", state: "SC" });
  });
  it("monitors event dates and recorded technicians rather than the current order schedule", () => {
    const data = demoDatabase();
    const order = data.orders[0]!;
    order.date = "2020-01-01";
    order.technician = "Novo responsável";
    order.details = orderDetailsSchema.parse({
      activities: ["Check-in", "Pausa", "Check-out"].map((kind, index) => ({
        id: `gps-${index}`, kind, at: `2026-10-15T${10 + index}:00:00.000Z`,
        technician: "Técnico original", reason: "", justification: "", origin: "Android",
      })),
    });
    const database = { ...data, orders: [order] };
    const filters = { ...defaultReportFilters(), from: "2026-10-15", to: "2026-10-15", technician: "Técnico original" };
    expect(monitoringRows(database, filters).map(({ activity }) => activity.kind)).toEqual(["Check-out", "Check-in"]);
    expect(monitoringRows(database, { ...filters, from: "2026-10-16" })).toEqual([]);
    expect(monitoringRows(database, { ...filters, technician: "Novo responsável" })).toEqual([]);
    expect(monitoringRows(database, { ...filters, clientId: "outro-cliente" })).toEqual([]);
  });

  it("filters tasks by date, client, technician, status, and query", () => {
    const data = demoDatabase();
    const order = data.orders[0]!;
    const target = {
      ...order,
      date: "2026-10-07",
      technician: "Técnico A",
      status: "Finalizada" as const,
    };
    const filters = {
      from: "2026-10-01",
      to: "2026-10-31",
      clientId: order.clientId,
      technician: "Técnico A",
      status: "Finalizada",
      query: order.code,
    };

    expect(filterOrders({ ...data, orders: [target] }, filters)).toEqual([
      target,
    ]);
    expect(filterOrders({ ...data, orders: [target] }, { ...filters, from: "2026-10-08" })).toEqual([]);
  });

  it("includes duration only after a completed checkout in finalized mode", () => {
    const data = demoDatabase();
    const order = data.orders[0]!;
    const withCheckOut = {
      ...order,
      status: "Finalizada" as const,
      details: orderDetailsSchema.parse({
        activities: [
          {
            id: "activity-1",
            kind: "Check-in",
            at: "2026-10-07T10:00:00.000Z",
            technician: order.technician,
            reason: "",
            justification: "",
            origin: "Web local",
          },
          {
            id: "activity-2",
            kind: "Pausa",
            at: "2026-10-07T10:30:00.000Z",
            technician: order.technician,
            reason: "Almoço",
            justification: "",
            origin: "Web local",
          },
          {
            id: "activity-3",
            kind: "Retorno",
            at: "2026-10-07T11:00:00.000Z",
            technician: order.technician,
            reason: "",
            justification: "",
            origin: "Web local",
          },
          {
            id: "activity-4",
            kind: "Check-out",
            at: "2026-10-07T11:30:00.000Z",
            technician: order.technician,
            reason: "",
            justification: "",
            origin: "Web local",
          },
        ],
      }),
    };
    const incomplete = {
      ...withCheckOut,
      id: `${withCheckOut.id}-partial`,
      details: orderDetailsSchema.parse({
        activities: withCheckOut.details?.activities.slice(0, 2),
      }),
    };
    const selected = hoursOrders([withCheckOut, incomplete], true);
    expect(selected).toEqual([withCheckOut]);
    expect(summarizeOrders(selected, Date.parse("2026-10-07T12:00:00.000Z"))).toMatchObject({
      finished: 1,
      workMs: 60 * 60 * 1000,
      pauseMs: 30 * 60 * 1000,
    });
  });

  it("flattens questionnaire answers without losing task context", () => {
    const data = demoDatabase();
    const order = data.orders[0]!;
    const populated = {
      ...order,
      details: orderDetailsSchema.parse({
        checklists: [
          {
            id: "checklist-1",
            title: "Inspeção",
            questions: [
              {
                id: "question-1",
                label: "Equipamento funcionando?",
                kind: "Check",
                required: true,
                answer: "Sim",
              },
            ],
          },
        ],
      }),
    };
    expect(questionnaireRows(data, [populated])).toEqual([
      expect.objectContaining({
        orderCode: order.code,
        questionnaire: "Inspeção",
        question: "Equipamento funcionando?",
        answer: "Sim",
        required: true,
      }),
    ]);
  });

  it("exports semicolon CSV with quoted and escaped cells", () => {
    expect(csvContent(["Nome", "Nota"], [['Cliente "A"', "Linha 1\nLinha 2"]])).toBe(
      '"Nome";"Nota"\r\n"Cliente ""A""";"Linha 1\nLinha 2"',
    );
  });

  it("filters expenses by date, collaborator, category, and description", () => {
    const expense = {
      id: "expense-1",
      date: "2026-10-07",
      technician: "Técnico A",
      type: "Combustível",
      value: 2500,
      description: "Visita preventiva",
      attachment: null,
    };
    const filters = {
      from: "2026-10-01",
      to: "2026-10-31",
      clientId: "",
      technician: "Técnico A",
      status: "Combustível",
      query: "preventiva",
    };

    expect(filterExpenses([expense], filters)).toEqual([expense]);
    expect(filterExpenses([expense], { ...filters, technician: "Técnico B" })).toEqual([]);
  });

  it("supplies defaults for report fields when loading an older backup", () => {
    const current = demoDatabase();
    const legacy = {
      ...current,
      expenses: undefined,
      settings: { ...current.settings, kilometerRate: undefined },
    };

    expect(validateDatabase(legacy)).toMatchObject({
      expenses: [],
      settings: { kilometerRate: 0 },
    });
  });
});
