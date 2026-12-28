begin;

-- Gym (client) users: linked to one client of the company payload; never read company_data directly.
alter table public.company_memberships drop constraint company_memberships_role_check;
alter table public.company_memberships add constraint company_memberships_role_check
  check (role in ('owner', 'admin', 'manager', 'technician', 'client'));
alter table public.company_memberships add column client_id text;
alter table public.company_memberships add constraint company_memberships_client_check
  check ((role = 'client') = (client_id is not null and char_length(client_id) between 1 and 200));

alter table public.company_user_logins drop constraint company_user_logins_role_check;
alter table public.company_user_logins add constraint company_user_logins_role_check
  check (role in ('admin', 'technician', 'client'));
alter table public.company_user_logins add column client_id text;
alter table public.company_user_logins add constraint company_user_logins_client_check
  check ((role = 'client') = (client_id is not null and char_length(client_id) between 1 and 200));

drop function public.reserve_company_user(uuid, uuid, text, text, text);
create function public.reserve_company_user(
  p_master uuid, p_request_id uuid, p_base text, p_name text, p_role text, p_client_id text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_company uuid;
  v_login text;
  v_number integer := 1;
  v_existing public.company_user_logins;
  v_client text := nullif(btrim(coalesce(p_client_id, '')), '');
begin
  select company_id into v_company from public.company_memberships
    where user_id = p_master and role = 'owner' for share;
  if v_company is null then
    raise exception using errcode = '42501', message = 'Somente o Master pode criar usuários.';
  end if;
  if p_request_id is null or p_base is null or p_base !~ '^[a-z][a-z0-9]{0,39}$'
    or p_name is null or char_length(btrim(p_name)) not between 1 and 100
    or p_role is null or p_role not in ('admin','technician','client') then
    raise exception 'Cadastro de usuário inválido.';
  end if;
  if (p_role = 'client') <> (v_client is not null) then
    raise exception 'Selecione a academia somente para usuários do tipo Cliente.';
  end if;
  if v_client is not null and not exists (
    select 1 from public.company_data d, jsonb_array_elements(d.payload->'clients') c
    where d.company_id = v_company and c->>'id' = v_client) then
    raise exception 'Academia não encontrada no cadastro de clientes.';
  end if;
  perform pg_advisory_xact_lock(734891201);
  select * into v_existing from public.company_user_logins where request_id = p_request_id;
  if found then
    if v_existing.requested_by <> p_master or v_existing.display_name <> btrim(p_name)
      or v_existing.role <> p_role or v_existing.client_id is distinct from v_client then
      raise exception 'Identificador de cadastro já utilizado.';
    end if;
    if v_existing.state <> 'complete' then
      raise exception 'Cadastro anterior não confirmado. Atualize a lista antes de tentar novamente.';
    end if;
    return jsonb_build_object('username',v_existing.username,'userId',v_existing.user_id);
  end if;
  loop
    v_login := p_base || case when v_number = 1 then '' else v_number::text end || '.aupha';
    exit when not exists (select 1 from public.company_user_logins where username = v_login)
      and not exists (select 1 from auth.users where lower(email) = v_login || '@users.aupha.invalid');
    v_number := v_number + 1;
    if v_number > 10000 then raise exception 'Não foi possível reservar um login para este nome.'; end if;
  end loop;
  insert into public.company_user_logins(request_id,username,company_id,requested_by,display_name,role,client_id)
    values(p_request_id,v_login,v_company,p_master,btrim(p_name),p_role,v_client);
  return jsonb_build_object('username',v_login,'userId',null);
end;
$$;

create or replace function public.complete_company_user(p_master uuid, p_request_id uuid, p_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_login public.company_user_logins;
begin
  select * into v_login from public.company_user_logins
    where request_id = p_request_id and requested_by = p_master for update;
  if not found or v_login.state <> 'reserved' then raise exception 'Reserva de usuário indisponível.'; end if;
  if not exists (select 1 from public.company_memberships
    where user_id = p_master and company_id = v_login.company_id and role = 'owner') then
    raise exception using errcode = '42501', message = 'Somente o Master pode criar usuários.';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id
    and email = v_login.username || '@users.aupha.invalid') then
    raise exception 'Conta Auth não corresponde à reserva.';
  end if;
  insert into public.company_memberships(user_id,company_id,role,display_name,client_id)
    values(p_user_id,v_login.company_id,v_login.role,v_login.display_name,v_login.client_id);
  update public.company_user_logins set user_id = p_user_id, state = 'complete'
    where request_id = p_request_id;
  return jsonb_build_object('username',v_login.username,'userId',p_user_id);
end;
$$;

create or replace function public.list_company_users()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_company uuid;
begin
  select company_id into v_company from public.company_memberships
    where user_id = auth.uid() and role = 'owner';
  if v_company is null then
    raise exception using errcode = '42501', message = 'Somente o Master pode gerenciar usuários.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'userId',m.user_id,'name',coalesce(nullif(m.display_name,''),u.email),
    'login',coalesce(l.username,u.email),'role',m.role,'clientId',m.client_id
  ) order by m.role,m.display_name,u.email)
    from public.company_memberships m join auth.users u on u.id = m.user_id
    left join public.company_user_logins l on l.user_id = m.user_id and l.state = 'complete'
    where m.company_id = v_company),'[]'::jsonb);
end;
$$;

create or replace function public.set_company_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_company uuid; v_member public.company_memberships;
begin
  select company_id into v_company from public.company_memberships
    where user_id = auth.uid() and role = 'owner' for share;
  if v_company is null then
    raise exception using errcode = '42501', message = 'Somente o Master pode alterar níveis.';
  end if;
  if p_role is null or p_role not in ('admin','technician') then raise exception 'Nível inválido.'; end if;
  select * into v_member from public.company_memberships
    where user_id = p_user_id and company_id = v_company for update;
  if not found then raise exception 'Usuário não pertence à empresa.'; end if;
  if v_member.role = 'owner' then raise exception 'A conta Master não pode ser alterada.'; end if;
  if v_member.role = 'client' then raise exception 'Usuário de academia não pode mudar de nível.'; end if;
  update public.company_memberships set role = p_role where user_id = p_user_id;
end;
$$;

create table public.service_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  client_id text not null check (char_length(client_id) between 1 and 200),
  equipment_id text not null check (char_length(equipment_id) between 1 and 200),
  equipment_name text not null check (char_length(equipment_name) between 1 and 1000),
  description text not null check (char_length(btrim(description)) between 5 and 2000),
  requested_by uuid references auth.users(id) on delete set null,
  requester_name text not null check (char_length(requester_name) between 1 and 200),
  status text not null default 'Aberto' check (status in ('Aberto','Em análise','OS gerada','Recusado')),
  order_id text check (order_id is null or char_length(order_id) between 1 and 200),
  response text not null default '' check (char_length(response) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'OS gerada') = (order_id is not null))
);
create index service_requests_company_created_idx on public.service_requests(company_id, created_at desc);
create index service_requests_requester_created_idx on public.service_requests(requested_by, created_at desc);
alter table public.service_requests enable row level security;
revoke all on public.service_requests from public, anon, authenticated;

create function public.service_request_json(p_request public.service_requests, p_payload jsonb)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_request.id, 'clientId', p_request.client_id, 'equipmentId', p_request.equipment_id,
    'equipmentName', p_request.equipment_name, 'description', p_request.description,
    'requesterName', p_request.requester_name, 'status', p_request.status,
    'orderId', p_request.order_id, 'response', p_request.response,
    'createdAt', p_request.created_at, 'updatedAt', p_request.updated_at,
    'orderCode', (select o->>'code' from jsonb_array_elements(p_payload->'orders') o
      where o->>'id' = p_request.order_id limit 1),
    'orderSituation', (select coalesce(o#>>'{details,situation}', o->>'status') from jsonb_array_elements(p_payload->'orders') o
      where o->>'id' = p_request.order_id limit 1)
  );
$$;

-- Public QR page: equipment summary and service history without report, notes or amounts.
create function public.public_equipment(p_company uuid, p_equipment text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_payload jsonb;
  v_equipment jsonb;
  v_member public.company_memberships;
  v_can_open boolean := false;
  v_requests jsonb := '[]'::jsonb;
begin
  if p_company is null or p_equipment is null or char_length(p_equipment) not between 1 and 200 then
    return null;
  end if;
  select payload into v_payload from public.company_data where company_id = p_company;
  if v_payload is null then return null; end if;
  select e into v_equipment from jsonb_array_elements(v_payload->'equipment') e
    where e->>'id' = p_equipment limit 1;
  if v_equipment is null then return null; end if;
  if auth.uid() is not null then
    select * into v_member from public.company_memberships
      where user_id = auth.uid() and company_id = p_company;
    if v_member.user_id is not null and v_equipment->>'unlinked' is null and (
      v_member.role in ('owner','admin')
      or (v_member.role = 'client' and v_member.client_id = v_equipment->>'clientId')) then
      v_can_open := true;
      select coalesce(jsonb_agg(public.service_request_json(r, v_payload) order by r.created_at desc), '[]'::jsonb)
        into v_requests
        from (select * from public.service_requests r
          where r.company_id = p_company and r.equipment_id = p_equipment
            and (v_member.role <> 'client' or r.client_id = v_member.client_id)
          order by r.created_at desc limit 20) r;
    end if;
  end if;
  return jsonb_build_object(
    'company', coalesce(v_payload#>>'{settings,company}', ''),
    'equipment', jsonb_build_object(
      'id', v_equipment->>'id', 'name', v_equipment->>'name',
      'category', coalesce(v_equipment->>'category', ''),
      'brand', coalesce(v_equipment#>>'{model,brand}', ''),
      'model', coalesce(v_equipment#>>'{model,name}', ''),
      'serial', coalesce(v_equipment->>'serial', ''),
      'assetCode', coalesce(v_equipment->>'assetCode', ''),
      'clientName', case when v_equipment->>'unlinked' is null then
        (select c->>'name' from jsonb_array_elements(v_payload->'clients') c
          where c->>'id' = v_equipment->>'clientId' limit 1) end
    ),
    'history', coalesce((select jsonb_agg(h order by h->>'date' desc, h->>'code' desc) from (
      select jsonb_build_object(
        'code', o->>'code', 'date', o->>'date', 'type', o->>'type',
        'situation', coalesce(o#>>'{details,situation}', o->>'status'),
        'technician', o->>'technician') h
      from jsonb_array_elements(v_payload->'orders') o
      where (o->>'equipmentId' = p_equipment or coalesce(o#>'{details,equipmentIds}', '[]'::jsonb) ? p_equipment)
      order by o->>'date' desc limit 200) history), '[]'::jsonb),
    'canOpenRequest', v_can_open,
    'requests', v_requests
  );
end;
$$;

create function public.open_service_request(p_company uuid, p_equipment text, p_description text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_member public.company_memberships;
  v_payload jsonb;
  v_equipment jsonb;
  v_request public.service_requests;
  v_description text := btrim(coalesce(p_description, ''));
begin
  select * into v_member from public.company_memberships
    where user_id = auth.uid() and company_id = p_company;
  if v_member.user_id is null or v_member.role not in ('owner','admin','client') then
    raise exception using errcode = '42501', message = 'Entre com o usuário da academia para abrir chamados.';
  end if;
  if char_length(v_description) not between 5 and 2000 then
    raise exception 'Descreva o problema com 5 a 2000 caracteres.';
  end if;
  select payload into v_payload from public.company_data where company_id = p_company;
  select e into v_equipment from jsonb_array_elements(v_payload->'equipment') e
    where e->>'id' = p_equipment limit 1;
  if v_equipment is null or v_equipment->>'unlinked' is not null then
    raise exception 'Equipamento não encontrado.';
  end if;
  if v_member.role = 'client' and v_member.client_id is distinct from v_equipment->>'clientId' then
    raise exception using errcode = '42501', message = 'Este equipamento não pertence à sua academia.';
  end if;
  if (select count(*) from public.service_requests
    where requested_by = v_member.user_id and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Limite diário de chamados atingido. Entre em contato com a assistência.';
  end if;
  insert into public.service_requests(company_id,client_id,equipment_id,equipment_name,description,requested_by,requester_name)
    values (p_company, v_equipment->>'clientId', p_equipment, left(v_equipment->>'name', 1000), v_description, v_member.user_id,
      left(coalesce(nullif(btrim(v_member.display_name),''), (select email from auth.users where id = v_member.user_id), 'Usuário'), 200))
    returning * into v_request;
  return public.service_request_json(v_request, v_payload);
end;
$$;

create function public.client_portal_data()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_member public.company_memberships;
  v_payload jsonb;
begin
  select * into v_member from public.company_memberships where user_id = auth.uid();
  if v_member.user_id is null or v_member.role <> 'client' then
    raise exception using errcode = '42501', message = 'Acesso exclusivo para usuários de academia.';
  end if;
  select payload into v_payload from public.company_data where company_id = v_member.company_id;
  return jsonb_build_object(
    'companyId', v_member.company_id,
    'company', coalesce(v_payload#>>'{settings,company}', ''),
    'name', coalesce(nullif(v_member.display_name, ''), 'Usuário'),
    'clientName', (select c->>'name' from jsonb_array_elements(v_payload->'clients') c
      where c->>'id' = v_member.client_id limit 1),
    'equipment', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e->>'id', 'name', e->>'name', 'category', coalesce(e->>'category', ''),
        'brand', coalesce(e#>>'{model,brand}', ''), 'model', coalesce(e#>>'{model,name}', ''),
        'serial', coalesce(e->>'serial', ''), 'assetCode', coalesce(e->>'assetCode', ''),
        'lastService', (select max(o->>'date') from jsonb_array_elements(v_payload->'orders') o
          where (o->>'equipmentId' = e->>'id' or coalesce(o#>'{details,equipmentIds}', '[]'::jsonb) ? (e->>'id')))
      ) order by e->>'name')
      from jsonb_array_elements(v_payload->'equipment') e
      where e->>'clientId' = v_member.client_id and e->>'unlinked' is null), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(public.service_request_json(r, v_payload) order by r.created_at desc)
      from (select * from public.service_requests r
        where r.company_id = v_member.company_id and r.client_id = v_member.client_id
        order by r.created_at desc limit 200) r), '[]'::jsonb)
  );
end;
$$;

create function public.list_service_requests()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_company uuid;
  v_payload jsonb;
begin
  select company_id into v_company from public.company_memberships
    where user_id = auth.uid() and role in ('owner','admin');
  if v_company is null then
    raise exception using errcode = '42501', message = 'Acesso restrito à equipe administrativa.';
  end if;
  select payload into v_payload from public.company_data where company_id = v_company;
  return coalesce((select jsonb_agg(public.service_request_json(r, v_payload) order by r.created_at desc)
    from (select * from public.service_requests r where r.company_id = v_company
      order by r.created_at desc limit 500) r), '[]'::jsonb);
end;
$$;

create function public.update_service_request(p_id uuid, p_status text, p_order_id text, p_response text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_company uuid;
  v_payload jsonb;
  v_request public.service_requests;
  v_order text := nullif(btrim(coalesce(p_order_id, '')), '');
begin
  select company_id into v_company from public.company_memberships
    where user_id = auth.uid() and role in ('owner','admin');
  if v_company is null then
    raise exception using errcode = '42501', message = 'Acesso restrito à equipe administrativa.';
  end if;
  if p_status is null or p_status not in ('Aberto','Em análise','OS gerada','Recusado') then
    raise exception 'Situação de chamado inválida.';
  end if;
  if (p_status = 'OS gerada') <> (v_order is not null) then
    raise exception 'Informe a OS somente ao marcar o chamado como OS gerada.';
  end if;
  select payload into v_payload from public.company_data where company_id = v_company;
  if v_order is not null and not exists (select 1 from jsonb_array_elements(v_payload->'orders') o where o->>'id' = v_order) then
    raise exception 'OS não encontrada. Salve a OS antes de vinculá-la ao chamado.';
  end if;
  update public.service_requests set status = p_status, order_id = v_order,
    response = left(btrim(coalesce(p_response, '')), 2000), updated_at = now()
    where id = p_id and company_id = v_company
    returning * into v_request;
  if v_request.id is null then raise exception 'Chamado não encontrado.'; end if;
  return public.service_request_json(v_request, v_payload);
end;
$$;

revoke all on function public.reserve_company_user(uuid,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.reserve_company_user(uuid,uuid,text,text,text,text) to service_role;
revoke all on function public.service_request_json(public.service_requests, jsonb) from public, anon, authenticated;
revoke all on function public.public_equipment(uuid,text) from public;
revoke all on function public.open_service_request(uuid,text,text) from public, anon;
revoke all on function public.client_portal_data() from public, anon;
revoke all on function public.list_service_requests() from public, anon;
revoke all on function public.update_service_request(uuid,text,text,text) from public, anon;
grant execute on function public.public_equipment(uuid,text) to anon, authenticated;
grant execute on function public.open_service_request(uuid,text,text) to authenticated;
grant execute on function public.client_portal_data() to authenticated;
grant execute on function public.list_service_requests() to authenticated;
grant execute on function public.update_service_request(uuid,text,text,text) to authenticated;

commit;
