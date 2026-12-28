import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoDatabase, getOrderDetails } from "./domain";

const owner = "00000000-0000-4000-8000-000000000011";
const gymUser = "00000000-0000-4000-8000-000000000012";
const company = "10000000-0000-4000-8000-000000000011";
const db = new PGlite();
const payload = demoDatabase();
const gym = payload.clients[0];
const otherGym = payload.clients.find((client) => client.id !== gym.id)!;
const ownEquipment = payload.equipment.find((item) => item.clientId === gym.id)!;
const foreignEquipment = payload.equipment.find((item) => item.clientId === otherGym.id)!;
const ownOrder = payload.orders.find((order) => order.equipmentId === ownEquipment.id)!;
ownOrder.notes = "Observação interna sigilosa";
const archivedOrder = { ...structuredClone(ownOrder), id: "os-arquivada", code: "OS-ARQ-1",
  details: { ...getOrderDetails(ownOrder), archived: true } };
payload.orders.push(archivedOrder);

async function as(user: string | null) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user ?? ""]);
  await db.exec(`set role ${user ? "authenticated" : "anon"}`);
}
async function call<T>(sql: string, params: unknown[] = []) {
  const result = await db.query<{ data: T }>(sql, params);
  return result.rows[0].data;
}

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    grant usage on schema auth to anon,authenticated;
    grant execute on function auth.uid() to anon,authenticated;
  `);
  for (const file of ["20261008010000_tenant_auth_and_company_data.sql", "20261009010000_android_technicians.sql",
    "20261009030000_user_levels.sql", "20261228010000_client_portal.sql", "20261229010000_equipment_number_public.sql"])
    await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"));
  await db.query("insert into auth.users values ($1,'owner@example.test')", [owner]);
  await db.query("insert into public.companies (id,name,created_by) values ($1,'Alpha Tec',$2)", [company, owner]);
  await db.query("insert into public.company_memberships (user_id,company_id,role,display_name) values ($1,$2,'owner','Master')", [owner, company]);
  await db.query("insert into public.company_data(company_id,payload) values ($1,$2)", [company, JSON.stringify(payload)]);
}, 30000);
afterAll(async () => { await db.close(); });

describe("portal da academia e QR dos equipamentos", () => {
  it("cria o usuário da academia vinculado a um cliente existente", async () => {
    await db.exec("reset role");
    const request = "20000000-0000-4000-8000-000000000001";
    await expect(db.query("select public.reserve_company_user($1,$2,'academia','Academia',$3,null)",
      [owner, request, "client"])).rejects.toThrow("Selecione a academia");
    await expect(db.query("select public.reserve_company_user($1,$2,'academia','Academia','client','inexistente')",
      [owner, request])).rejects.toThrow("Academia não encontrada");
    await expect(db.query("select public.reserve_company_user($1,$2,'academia','Academia','technician',$3)",
      [owner, request, gym.id])).rejects.toThrow("Selecione a academia");
    const reserved = await call<{ username: string }>("select public.reserve_company_user($1,$2,'academia','Academia','client',$3) as data",
      [owner, request, gym.id]);
    expect(reserved.username).toBe("academia.aupha");
    await db.query("insert into auth.users values ($1,$2)", [gymUser, `${reserved.username}@users.aupha.invalid`]);
    await db.query("select public.complete_company_user($1,$2,$3)", [owner, request, gymUser]);
    await as(owner);
    const users = await call<{ role: string; clientId: string | null }[]>("select public.list_company_users() as data");
    expect(users).toContainEqual(expect.objectContaining({ role: "client", clientId: gym.id }));
    await expect(db.query("select public.set_company_user_role($1,'admin')", [gymUser])).rejects.toThrow("academia");
  });

  it("não deixa o usuário da academia ler os dados da empresa", async () => {
    await as(gymUser);
    expect((await db.query("select * from public.company_data")).rows).toHaveLength(0);
    await expect(db.query("select public.mobile_company_data()")).rejects.toThrow();
    await expect(db.query("select public.list_service_requests()")).rejects.toThrow("restrito");
    const portal = await call<{ clientName: string; equipment: { id: string; number: number }[] }>("select public.client_portal_data() as data");
    expect(portal.clientName).toBe(gym.name);
    expect(portal.equipment).toContainEqual(expect.objectContaining({ id: ownEquipment.id, number: ownEquipment.number }));
    expect(portal.equipment.map((item) => item.id)).toContain(ownEquipment.id);
    expect(portal.equipment.map((item) => item.id)).not.toContain(foreignEquipment.id);
  });

  it("mostra a página pública do QR sem login, sem valores nem observações", async () => {
    await as(null);
    const page = await call<{ equipment: { name: string; clientName: string; number: number }; history: object[]; canOpenRequest: boolean }>(
      "select public.public_equipment($1,$2) as data", [company, ownEquipment.id]);
    expect(ownEquipment.number).toBeGreaterThan(0);
    expect(page.equipment).toMatchObject({ name: ownEquipment.name, clientName: gym.name, number: ownEquipment.number });
    expect(page.history).toContainEqual(expect.objectContaining({ code: ownOrder.code, technician: ownOrder.technician }));
    expect(page.history).toContainEqual(expect.objectContaining({ code: archivedOrder.code }));
    expect(page.canOpenRequest).toBe(false);
    expect(JSON.stringify(page)).not.toContain("sigilosa");
    expect(JSON.stringify(page)).not.toContain("price");
    expect(await call("select public.public_equipment($1,'nao-existe') as data", [company])).toBeNull();
    await expect(db.query("select public.open_service_request($1,$2,'Esteira parada')", [company, ownEquipment.id])).rejects.toThrow();
  });

  it("abre chamados só para equipamentos da própria academia e acompanha a OS gerada", async () => {
    await as(gymUser);
    const foreign = await call<{ canOpenRequest: boolean }>("select public.public_equipment($1,$2) as data", [company, foreignEquipment.id]);
    expect(foreign.canOpenRequest).toBe(false);
    await expect(db.query("select public.open_service_request($1,$2,'Esteira parada')", [company, foreignEquipment.id]))
      .rejects.toThrow("não pertence");
    await expect(db.query("select public.open_service_request($1,$2,'ok')", [company, ownEquipment.id])).rejects.toThrow("5 a 2000");
    const opened = await call<{ id: string; status: string; requesterName: string }>(
      "select public.open_service_request($1,$2,'Esteira parando sozinha') as data", [company, ownEquipment.id]);
    expect(opened).toMatchObject({ status: "Aberto", requesterName: "Academia" });
    const page = await call<{ canOpenRequest: boolean; requests: { id: string }[] }>(
      "select public.public_equipment($1,$2) as data", [company, ownEquipment.id]);
    expect(page.canOpenRequest).toBe(true);
    expect(page.requests.map((item) => item.id)).toEqual([opened.id]);

    await as(owner);
    expect(await call<{ id: string }[]>("select public.list_service_requests() as data")).toHaveLength(1);
    await expect(db.query("select public.update_service_request($1,'OS gerada','nao-existe','')", [opened.id])).rejects.toThrow("OS não encontrada");
    await expect(db.query("select public.update_service_request($1,'Em análise',$2,'')", [opened.id, ownOrder.id])).rejects.toThrow("somente");
    await db.query("select public.update_service_request($1,'OS gerada',$2,'Técnico agendado')", [opened.id, ownOrder.id]);

    await as(gymUser);
    const portal = await call<{ requests: { status: string; orderCode: string; response: string }[] }>("select public.client_portal_data() as data");
    expect(portal.requests[0]).toMatchObject({ status: "OS gerada", orderCode: ownOrder.code, response: "Técnico agendado" });
    await expect(db.query("select public.update_service_request($1,'Recusado',null,'')", [opened.id])).rejects.toThrow("restrito");
  });
});
