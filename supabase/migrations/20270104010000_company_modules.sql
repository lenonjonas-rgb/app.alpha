-- Módulos do sistema liberados por contrato. Empresas sem contrato (ou contratos antigos) recebem todos os módulos.
begin;

alter table public.company_contracts add column modules text[] not null
  default array['operation', 'registry', 'finance', 'admin']::text[];
alter table public.company_contracts add constraint company_contracts_modules_check check (
  cardinality(modules) <= 50
  and array_to_string(modules, ',') ~ '^([a-z][a-z0-9_]{1,39}(,[a-z][a-z0-9_]{1,39})*)?$'
);

create or replace function public.platform_contract_json(k public.company_contracts)
returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'document', k.document, 'contactName', k.contact_name, 'contactEmail', k.contact_email,
    'contactPhone', k.contact_phone, 'plan', k.plan, 'monthlyCents', k.monthly_cents,
    'dueDay', k.due_day, 'startDate', k.start_date, 'endDate', k.end_date,
    'userLimit', k.user_limit, 'status', k.status, 'notes', k.notes,
    'attachmentName', k.attachment_name, 'updatedAt', k.updated_at, 'modules', to_jsonb(k.modules))
$$;

create or replace function public.platform_save_contract(p_company uuid, p_contract jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_attachment boolean;
  v_modules text[];
begin
  perform public.platform_require_admin();
  if not exists (select 1 from public.companies where id = p_company) then
    raise exception 'Empresa não encontrada.';
  end if;
  if p_contract is null or jsonb_typeof(p_contract) is distinct from 'object' then
    raise exception 'Contrato inválido.';
  end if;
  v_attachment := p_contract ? 'attachment';
  if p_contract ? 'modules' then
    if jsonb_typeof(p_contract -> 'modules') is distinct from 'array'
      or exists (select 1 from jsonb_array_elements(p_contract -> 'modules') e where jsonb_typeof(e) <> 'string') then
      raise exception 'Módulos inválidos.';
    end if;
    v_modules := array(select distinct m from jsonb_array_elements_text(p_contract -> 'modules') m order by m);
  end if;
  insert into public.company_contracts as c (
    company_id, document, contact_name, contact_email, contact_phone, plan, monthly_cents, due_day,
    start_date, end_date, user_limit, notes, attachment_name, attachment_data, modules
  ) values (
    p_company,
    btrim(coalesce(p_contract ->> 'document', '')),
    btrim(coalesce(p_contract ->> 'contactName', '')),
    btrim(coalesce(p_contract ->> 'contactEmail', '')),
    btrim(coalesce(p_contract ->> 'contactPhone', '')),
    btrim(coalesce(p_contract ->> 'plan', '')),
    (p_contract ->> 'monthlyCents')::bigint,
    (p_contract ->> 'dueDay')::smallint,
    (p_contract ->> 'startDate')::date,
    nullif(p_contract ->> 'endDate', '')::date,
    (p_contract ->> 'userLimit')::integer,
    coalesce(p_contract ->> 'notes', ''),
    case when v_attachment then p_contract #>> '{attachment,name}' end,
    case when v_attachment then p_contract #>> '{attachment,data}' end,
    coalesce(v_modules, array['operation', 'registry', 'finance', 'admin']::text[])
  )
  on conflict (company_id) do update set
    document = excluded.document, contact_name = excluded.contact_name,
    contact_email = excluded.contact_email, contact_phone = excluded.contact_phone,
    plan = excluded.plan, monthly_cents = excluded.monthly_cents, due_day = excluded.due_day,
    start_date = excluded.start_date, end_date = excluded.end_date,
    user_limit = excluded.user_limit, notes = excluded.notes,
    attachment_name = case when v_attachment then excluded.attachment_name else c.attachment_name end,
    attachment_data = case when v_attachment then excluded.attachment_data else c.attachment_data end,
    modules = case when v_modules is not null then excluded.modules else c.modules end,
    updated_at = now();
end;
$$;

-- Módulos liberados para a empresa do usuário logado.
create function public.company_modules()
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce((select k.modules from public.company_memberships m
    join public.company_contracts k on k.company_id = m.company_id
    where m.user_id = auth.uid() order by m.created_at limit 1),
    array['operation', 'registry', 'finance', 'admin']::text[])
$$;

revoke all on function public.platform_contract_json(public.company_contracts) from public, anon, authenticated;
revoke all on function public.platform_save_contract(uuid, jsonb) from public, anon;
grant execute on function public.platform_save_contract(uuid, jsonb) to authenticated;
revoke all on function public.company_modules() from public, anon;
grant execute on function public.company_modules() to authenticated;

commit;
