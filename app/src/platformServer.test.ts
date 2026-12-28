import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoDatabase, emptyDatabase } from "./domain";

const platform = "00000000-0000-4000-8000-000000000021";
const tenantOwner = "00000000-0000-4000-8000-000000000022";
const newMaster = "00000000-0000-4000-8000-000000000023";
const gymUser = "00000000-0000-4000-8000-000000000024";
const alpha = "10000000-0000-4000-8000-000000000021";
let tenant = "";
const db = new PGlite();
const payload = demoDatabase();
const gym = payload.clients[0];
const contract = {
  document: "11222333000181", contactName: "Maria", contactEmail: "maria@x.test", contactPhone: "11999999999",
  plan: "Profissional", monthlyCents: 19900, dueDay: 10, startDate: "2027-01-01", endDate: "", userLimit: 1, notes: "",
};

async function as(user: string | null, role = user ? "authenticated" : "anon") {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user ?? ""]);
  await db.exec(`set role ${role}`);
}
async function call<T>(sql: string, params: unknown[] = []) {
  const result = await db.query<{ data: T }>(sql, params);
  return result.rows[0].data;
}
const reserve = (actor: string, request: string, name: string, role: string, client: string | null, company: string | null) =>
  call<{ username: string; userId: string | null }>(
    "select public.reserve_company_user($1,$2,$3,$4,$5,$6,$7) as data",
    [actor, request, name.toLowerCase(), name, role, client, company]);

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
    grant usage on schema auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
  `);
  for (const file of ["20261008010000_tenant_auth_and_company_data.sql", "20261009010000_android_technicians.sql",
    "20261009030000_user_levels.sql", "20261228010000_client_portal.sql", "20261229010000_equipment_number_public.sql",
    "20261230010000_service_request_numbers.sql", "20261231010000_public_service_requests.sql",
    "20270101010000_service_request_photos_public_report.sql", "20270102010000_notification_states.sql",
    "20270103010000_platform_admin.sql", "20270104010000_company_modules.sql"])
    await db.exec(await readFile(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8"));
  await db.query("insert into auth.users values ($1,'dono@example.test'),($2,'outro@example.test')", [platform, tenantOwner]);
  await db.query("insert into public.companies (id,name,created_by) values ($1,'Alpha Tec',$2)", [alpha, platform]);
  await db.query("insert into public.company_memberships (user_id,company_id,role,display_name) values ($1,$2,'owner','Dono')", [platform, alpha]);
  await db.query("insert into public.company_data(company_id,payload) values ($1,$2)", [alpha, JSON.stringify(payload)]);
  await db.query("insert into public.platform_admins(user_id) values ($1)", [platform]);
}, 30000);
afterAll(async () => { await db.close(); });

describe("Painel da plataforma", () => {
  it("cria empresa com contrato e anexo, sem expor o PDF na listagem", async () => {
    await as(platform);
    expect(await call<boolean>("select public.platform_is_admin() as data")).toBe(true);
    const created = await call<string>("select public.platform_create_company('Academia Nova',$1,$2) as data",
      [JSON.stringify(emptyDatabase("Academia Nova", "Maria")), JSON.stringify({ ...contract, attachment: { name: "contrato.pdf", data: "data:application/pdf;base64,JVBERg==" } })]);
    tenant = created;
    const list = await call<{ id: string; name: string; users: number; contract: Record<string, unknown> | null }[]>("select public.platform_list_companies() as data");
    const row = list.find((item) => item.id === tenant)!;
    expect(row.contract).toMatchObject({ plan: "Profissional", monthlyCents: 19900, userLimit: 1, status: "active", attachmentName: "contrato.pdf" });
    expect(JSON.stringify(list)).not.toContain("base64");
    expect(list.find((item) => item.id === alpha)!.contract).toBeNull();
    expect(await call("select public.platform_contract_attachment($1) as data", [tenant])).toEqual({ name: "contrato.pdf", data: "data:application/pdf;base64,JVBERg==" });
    await db.query("select public.platform_save_contract($1,$2)", [tenant, JSON.stringify({ ...contract, plan: "Básico" })]);
    expect(await call("select public.platform_contract_attachment($1) as data", [tenant])).not.toBeNull();
  });

  it("nega o painel a Master de empresa, anônimos e acesso direto às tabelas", async () => {
    await db.exec("reset role");
    await db.query("insert into public.company_memberships (user_id,company_id,role,display_name) values ($1,$2,'owner','Outro')", [tenantOwner, tenant]);
    await as(tenantOwner);
    expect(await call<boolean>("select public.platform_is_admin() as data")).toBe(false);
    await expect(db.query("select public.platform_list_companies()")).rejects.toThrow("administrador da plataforma");
    await expect(db.query("select public.platform_save_contract($1,$2)", [tenant, JSON.stringify({ ...contract, userLimit: 99 })])).rejects.toThrow("administrador da plataforma");
    await expect(db.query("select * from public.company_contracts")).rejects.toThrow("permission denied");
    await expect(db.query("select public.set_company_user_role($1,'admin')", [tenantOwner])).rejects.toThrow("permission denied");
    await expect(db.query("select public.create_company_for_current_user('X','{}')")).rejects.toThrow("permission denied");
    await expect(db.query("select public.reserve_company_user($1,$2,'joao','João','technician',null,null)", [tenantOwner, crypto.randomUUID()])).rejects.toThrow("permission denied");
    await as(null);
    await expect(db.query("select public.platform_is_admin()")).rejects.toThrow("permission denied");
  });

  it("só a plataforma cria a equipe e respeita o limite do contrato; o Master cria só academias", async () => {
    await as(null, "service_role");
    await expect(reserve(tenantOwner, crypto.randomUUID(), "Joao", "technician", null, null)).rejects.toThrow("administrador da plataforma");
    await expect(reserve(tenantOwner, crypto.randomUUID(), "Joao", "technician", null, tenant)).rejects.toThrow("administrador da plataforma");
    // A empresa já tem 1 usuário da equipe (o Master), que é o limite do contrato.
    await expect(reserve(platform, crypto.randomUUID(), "Joao", "technician", null, tenant)).rejects.toThrow("Limite de usuários do contrato atingido (1)");
    await as(platform);
    await db.query("select public.platform_save_contract($1,$2)", [tenant, JSON.stringify({ ...contract, userLimit: 2 })]);
    await as(null, "service_role");
    const request = crypto.randomUUID();
    const reserved = await reserve(platform, request, "Bruno", "owner", null, tenant);
    expect(reserved).toEqual({ username: "bruno.aupha", userId: null });
    await db.exec("reset role");
    await db.query("insert into auth.users values ($1,'bruno.aupha@users.aupha.invalid')", [newMaster]);
    await as(null, "service_role");
    await call("select public.complete_company_user($1,$2,$3) as data", [platform, request, newMaster]);
    await expect(reserve(platform, crypto.randomUUID(), "Carla", "admin", null, tenant)).rejects.toThrow("Limite");
    const gymRequest = crypto.randomUUID();
    expect((await reserve(platform, gymRequest, "Academia", "client", gym.id, null)).username).toBe("academia.aupha");
    await db.exec("reset role");
    await db.query("insert into auth.users values ($1,'academia.aupha@users.aupha.invalid')", [gymUser]);
    await as(null, "service_role");
    await call("select public.complete_company_user($1,$2,$3) as data", [platform, gymRequest, gymUser]);
  });

  it("exclui e redefine somente com a permissão correta e nunca reaproveita o login", async () => {
    await as(null, "service_role");
    await expect(db.query("select public.remove_company_user($1,$2)", [tenantOwner, newMaster])).rejects.toThrow("administrador da plataforma");
    await expect(db.query("select public.check_company_user_change($1,$2)", [tenantOwner, platform])).rejects.toThrow("administrador da plataforma");
    await expect(db.query("select public.remove_company_user($1,$2)", [platform, platform])).rejects.toThrow("própria conta");
    await db.query("select public.check_company_user_change($1,$2)", [platform, newMaster]);
    await db.query("select public.remove_company_user($1,$2)", [platform, newMaster]);
    await db.query("select public.remove_company_user($1,$2)", [platform, gymUser]);
    await db.exec("reset role");
    const logins = await db.query<{ username: string; state: string; user_id: string | null }>(
      "select username,state,user_id from public.company_user_logins where username in ('bruno.aupha','academia.aupha') order by username");
    expect(logins.rows).toEqual([
      { username: "academia.aupha", state: "deleted", user_id: null },
      { username: "bruno.aupha", state: "deleted", user_id: null },
    ]);
    await as(null, "service_role");
    expect((await reserve(platform, crypto.randomUUID(), "Bruno", "admin", null, tenant)).username).toBe("bruno2.aupha");
  });

  it("suspende a empresa, informa a situação aos usuários e bloqueia novos cadastros", async () => {
    await as(null, "service_role");
    const users = await call<string[]>("select public.set_company_contract_status($1,$2,'suspended') as data", [platform, tenant]);
    expect(users).toEqual([tenantOwner]);
    await expect(db.query("select public.set_company_contract_status($1,$2,'active')", [tenantOwner, tenant])).rejects.toThrow("administrador da plataforma");
    await expect(db.query("select public.set_company_contract_status($1,$2,'active')", [platform, alpha])).rejects.toThrow("Cadastre o contrato");
    await expect(reserve(platform, crypto.randomUUID(), "Diego", "technician", null, tenant)).rejects.toThrow("não está ativo");
    await as(tenantOwner);
    expect(await call<string>("select public.company_access_status() as data")).toBe("suspended");
    await as(platform);
    expect(await call<string>("select public.company_access_status() as data")).toBe("active");
    await db.query("select public.platform_set_user_role($1,'admin')", [tenantOwner]);
    await expect(db.query("select public.platform_set_user_role($1,'admin')", [platform])).rejects.toThrow("própria conta");
  });

  it("libera módulos por contrato, preservando-os quando o contrato é salvo sem a lista", async () => {
    await as(tenantOwner);
    expect(await call<string[]>("select public.company_modules() as data")).toEqual(["operation", "registry", "finance", "admin"]);
    await as(platform);
    await db.query("select public.platform_save_contract($1,$2)", [tenant, JSON.stringify({ ...contract, modules: ["registry", "operation", "operation"] })]);
    await db.query("select public.platform_save_contract($1,$2)", [tenant, JSON.stringify({ ...contract, plan: "Outro" })]);
    const list = await call<{ id: string; contract: { modules: string[] } | null }[]>("select public.platform_list_companies() as data");
    expect(list.find((item) => item.id === tenant)!.contract!.modules).toEqual(["operation", "registry"]);
    await expect(db.query("select public.platform_save_contract($1,$2)", [tenant, JSON.stringify({ ...contract, modules: ["Financeiro!"] })])).rejects.toThrow();
    await as(tenantOwner);
    expect(await call<string[]>("select public.company_modules() as data")).toEqual(["operation", "registry"]);
    await as(null);
    await expect(db.query("select public.company_modules()")).rejects.toThrow("permission denied");
  });
});
