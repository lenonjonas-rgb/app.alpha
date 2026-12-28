-- Painel da plataforma: o administrador do ecossistema cadastra as empresas clientes, seus contratos
-- (com limite de usuários) e cria/exclui os usuários da equipe de cada empresa.
-- O Master de cada empresa continua criando apenas os usuários das academias (Cliente).
begin;

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

create table public.company_contracts (
  company_id uuid primary key references public.companies (id) on delete cascade,
  document text not null default '' check (char_length(document) <= 20),
  contact_name text not null default '' check (char_length(contact_name) <= 100),
  contact_email text not null default '' check (char_length(contact_email) <= 200),
  contact_phone text not null default '' check (char_length(contact_phone) <= 40),
  plan text not null check (char_length(btrim(plan)) between 1 and 100),
  monthly_cents bigint not null check (monthly_cents between 0 and 100000000000),
  due_day smallint not null check (due_day between 1 and 31),
  start_date date not null,
  end_date date check (end_date is null or end_date >= start_date),
  user_limit integer not null check (user_limit between 1 and 1000),
  status text not null default 'active' check (status in ('active', 'suspended', 'cancelled')),
  notes text not null default '' check (char_length(notes) <= 2000),
  attachment_name text check (attachment_name is null or char_length(attachment_name) between 1 and 200),
  attachment_data text check (attachment_data is null
    or (attachment_data like 'data:application/pdf;base64,%' and char_length(attachment_data) <= 2800000)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((attachment_name is null) = (attachment_data is null))
);
alter table public.company_contracts enable row level security;
revoke all on public.company_contracts from public, anon, authenticated;

alter table public.company_user_logins drop constraint company_user_logins_role_check;
alter table public.company_user_logins add constraint company_user_logins_role_check
  check (role in ('owner', 'admin', 'technician', 'client'));
alter table public.company_user_logins drop constraint company_user_logins_state_check;
alter table public.company_user_logins add constraint company_user_logins_state_check
  check (state in ('reserved', 'complete', 'failed', 'deleted'));

create function public.platform_require_admin()
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or not exists (select 1 from public.platform_admins where user_id = v_user) then
    raise exception using errcode = '42501', message = 'Acesso restrito ao administrador da plataforma.';
  end if;
  return v_user;
end;
$$;

create function public.platform_is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.platform_admins where user_id = auth.uid()) $$;

create function public.platform_contract_json(k public.company_contracts)
returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object(
    'document', k.document, 'contactName', k.contact_name, 'contactEmail', k.contact_email,
    'contactPhone', k.contact_phone, 'plan', k.plan, 'monthlyCents', k.monthly_cents,
    'dueDay', k.due_day, 'startDate', k.start_date, 'endDate', k.end_date,
    'userLimit', k.user_limit, 'status', k.status, 'notes', k.notes,
    'attachmentName', k.attachment_name, 'updatedAt', k.updated_at)
$$;

create function public.platform_save_contract(p_company uuid, p_contract jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_attachment boolean;
begin
  perform public.platform_require_admin();
  if not exists (select 1 from public.companies where id = p_company) then
    raise exception 'Empresa não encontrada.';
  end if;
  if p_contract is null or jsonb_typeof(p_contract) is distinct from 'object' then
    raise exception 'Contrato inválido.';
  end if;
  v_attachment := p_contract ? 'attachment';
  insert into public.company_contracts as c (
    company_id, document, contact_name, contact_email, contact_phone, plan, monthly_cents, due_day,
    start_date, end_date, user_limit, notes, attachment_name, attachment_data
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
    case when v_attachment then p_contract #>> '{attachment,data}' end
  )
  on conflict (company_id) do update set
    document = excluded.document, contact_name = excluded.contact_name,
    contact_email = excluded.contact_email, contact_phone = excluded.contact_phone,
    plan = excluded.plan, monthly_cents = excluded.monthly_cents, due_day = excluded.due_day,
    start_date = excluded.start_date, end_date = excluded.end_date,
    user_limit = excluded.user_limit, notes = excluded.notes,
    attachment_name = case when v_attachment then excluded.attachment_name else c.attachment_name end,
    attachment_data = case when v_attachment then excluded.attachment_data else c.attachment_data end,
    updated_at = now();
end;
$$;

create function public.platform_create_company(p_name text, p_payload jsonb, p_contract jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := public.platform_require_admin();
  v_company uuid;
begin
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
    raise exception 'Informe o nome da empresa (até 100 caracteres).';
  end if;
  if p_payload is null
    or jsonb_typeof(p_payload) is distinct from 'object'
    or p_payload ->> 'version' is distinct from '1'
    or jsonb_typeof(p_payload -> 'clients') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'equipment') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'products') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'services') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'orders') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'quotes') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'movements') is distinct from 'array'
    or jsonb_typeof(p_payload -> 'settings') is distinct from 'object'
    or p_payload #>> '{settings,company}' is distinct from btrim(p_name)
    or octet_length(p_payload::text) > 5000000
  then
    raise exception using errcode = '22023', message = 'Dados iniciais da empresa inválidos.';
  end if;
  insert into public.companies (name, created_by) values (btrim(p_name), v_admin) returning id into v_company;
  insert into public.company_data (company_id, payload) values (v_company, p_payload);
  perform public.platform_save_contract(v_company, p_contract);
  return v_company;
end;
$$;

create function public.platform_list_companies()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.platform_require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'createdAt', c.created_at,
      'contract', case when k.company_id is null then null else public.platform_contract_json(k) end,
      'users', (select count(*) from public.company_memberships m where m.company_id = c.id and m.role <> 'client'),
      'clientUsers', (select count(*) from public.company_memberships m where m.company_id = c.id and m.role = 'client')
    ) order by lower(c.name))
    from public.companies c left join public.company_contracts k on k.company_id = c.id), '[]'::jsonb);
end;
$$;

create function public.platform_contract_attachment(p_company uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.platform_require_admin();
  return (select jsonb_build_object('name', attachment_name, 'data', attachment_data)
    from public.company_contracts where company_id = p_company and attachment_data is not null);
end;
$$;

create function public.platform_list_company_users(p_company uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.platform_require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'userId', m.user_id, 'name', coalesce(nullif(m.display_name, ''), u.email),
      'login', coalesce(l.username, u.email), 'role', m.role, 'clientId', m.client_id,
      'clientName', (select c ->> 'name' from public.company_data d, jsonb_array_elements(d.payload -> 'clients') c
        where d.company_id = m.company_id and c ->> 'id' = m.client_id limit 1),
      'platformAdmin', exists (select 1 from public.platform_admins a where a.user_id = m.user_id)
    ) order by m.role = 'client', m.role, m.display_name, u.email)
    from public.company_memberships m join auth.users u on u.id = m.user_id
    left join public.company_user_logins l on l.user_id = m.user_id and l.state = 'complete'
    where m.company_id = p_company), '[]'::jsonb);
end;
$$;

create function public.platform_set_user_role(p_user_id uuid, p_role text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid := public.platform_require_admin();
  v_member public.company_memberships;
begin
  if p_role is null or p_role not in ('owner', 'admin', 'technician') then raise exception 'Nível inválido.'; end if;
  if p_user_id = v_admin then raise exception 'Você não pode alterar o nível da própria conta.'; end if;
  select * into v_member from public.company_memberships where user_id = p_user_id for update;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if v_member.role = 'client' then raise exception 'Usuário de academia não pode mudar de nível.'; end if;
  update public.company_memberships set role = p_role where user_id = p_user_id;
end;
$$;

-- Situação de acesso da empresa do usuário logado; o administrador da plataforma nunca é bloqueado.
create function public.company_access_status()
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.platform_admins where user_id = auth.uid()) then 'active'
    else coalesce((select k.status from public.company_memberships m
      join public.company_contracts k on k.company_id = m.company_id
      where m.user_id = auth.uid() order by m.created_at limit 1), 'active')
  end
$$;

-- Usado pela função manage-users com o JWT de quem chama, para decidir o que ela pode fazer.
create function public.manage_users_context()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'platformAdmin', exists (select 1 from public.platform_admins where user_id = auth.uid()),
    'ownerCompany', (select company_id from public.company_memberships where user_id = auth.uid() and role = 'owner' order by created_at limit 1))
$$;

drop function public.reserve_company_user(uuid, uuid, text, text, text, text);
create function public.reserve_company_user(
  p_master uuid, p_request_id uuid, p_base text, p_name text, p_role text,
  p_client_id text default null, p_company uuid default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_company uuid;
  v_login text;
  v_number integer := 1;
  v_existing public.company_user_logins;
  v_contract public.company_contracts;
  v_client text := nullif(btrim(coalesce(p_client_id, '')), '');
begin
  if p_company is not null then
    if not exists (select 1 from public.platform_admins where user_id = p_master) then
      raise exception using errcode = '42501', message = 'Somente o administrador da plataforma cria usuários da equipe.';
    end if;
    select id into v_company from public.companies where id = p_company for share;
    if v_company is null then raise exception 'Empresa não encontrada.'; end if;
    if p_role is null or p_role not in ('owner', 'admin', 'technician') then
      raise exception 'Cadastro de usuário inválido.';
    end if;
  else
    select company_id into v_company from public.company_memberships
      where user_id = p_master and role = 'owner' for share;
    if v_company is null then
      raise exception using errcode = '42501', message = 'Somente o Master pode criar usuários.';
    end if;
    if p_role is distinct from 'client' then
      raise exception using errcode = '42501', message = 'Usuários da equipe são criados pelo administrador da plataforma.';
    end if;
  end if;
  if p_request_id is null or p_base is null or p_base !~ '^[a-z][a-z0-9]{0,39}$'
    or p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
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
    if v_existing.requested_by <> p_master or v_existing.company_id <> v_company
      or v_existing.display_name <> btrim(p_name)
      or v_existing.role <> p_role or v_existing.client_id is distinct from v_client then
      raise exception 'Identificador de cadastro já utilizado.';
    end if;
    if v_existing.state <> 'complete' then
      raise exception 'Cadastro anterior não confirmado. Atualize a lista antes de tentar novamente.';
    end if;
    return jsonb_build_object('username',v_existing.username,'userId',v_existing.user_id);
  end if;
  select * into v_contract from public.company_contracts where company_id = v_company;
  if found then
    if v_contract.status <> 'active' then
      raise exception 'O contrato da empresa não está ativo.';
    end if;
    -- Reservas recentes ainda em andamento contam no limite; reservas abandonadas expiram.
    if p_role <> 'client' and (
      (select count(*) from public.company_memberships where company_id = v_company and role <> 'client')
      + (select count(*) from public.company_user_logins where company_id = v_company and role <> 'client'
          and state = 'reserved' and created_at > now() - interval '15 minutes')
    ) >= v_contract.user_limit then
      raise exception 'Limite de usuários do contrato atingido (%).', v_contract.user_limit;
    end if;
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
  if v_login.role = 'client' then
    if not exists (select 1 from public.company_memberships
      where user_id = p_master and company_id = v_login.company_id and role = 'owner') then
      raise exception using errcode = '42501', message = 'Somente o Master pode criar usuários.';
    end if;
  elsif not exists (select 1 from public.platform_admins where user_id = p_master) then
    raise exception using errcode = '42501', message = 'Somente o administrador da plataforma cria usuários da equipe.';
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

-- Quem pode excluir ou redefinir a senha de um usuário: o administrador da plataforma (qualquer usuário,
-- exceto administradores da plataforma) ou o Master da empresa (apenas usuários de academia).
create function public.authorize_company_user_change(p_actor uuid, p_user uuid)
returns public.company_memberships
language plpgsql security definer set search_path = ''
as $$
declare v_member public.company_memberships;
begin
  select * into v_member from public.company_memberships where user_id = p_user for update;
  if not found then raise exception 'Usuário não encontrado.'; end if;
  if p_actor = p_user then raise exception 'Use "Alterar minha senha" para a própria conta.'; end if;
  if exists (select 1 from public.platform_admins where user_id = p_user) then
    raise exception using errcode = '42501', message = 'A conta do administrador da plataforma não pode ser alterada aqui.';
  end if;
  if not exists (select 1 from public.platform_admins where user_id = p_actor)
    and not (v_member.role = 'client' and exists (select 1 from public.company_memberships
      where user_id = p_actor and company_id = v_member.company_id and role = 'owner')) then
    raise exception using errcode = '42501', message = 'Somente o administrador da plataforma pode alterar este usuário.';
  end if;
  return v_member;
end;
$$;

create function public.check_company_user_change(p_actor uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$ begin perform public.authorize_company_user_change(p_actor, p_user); end; $$;

-- Remove o vínculo; a função manage-users exclui (ou bloqueia) a conta Auth em seguida.
-- O login reservado nunca volta a ser usado.
create function public.remove_company_user(p_actor uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.authorize_company_user_change(p_actor, p_user);
  delete from public.notification_states where user_id = p_user;
  delete from public.company_memberships where user_id = p_user;
  update public.company_user_logins set state = 'deleted', user_id = null where user_id = p_user;
end;
$$;

-- Altera a situação do contrato e devolve as contas a bloquear/desbloquear no Auth.
create function public.set_company_contract_status(p_actor uuid, p_company uuid, p_status text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.platform_admins where user_id = p_actor) then
    raise exception using errcode = '42501', message = 'Acesso restrito ao administrador da plataforma.';
  end if;
  if p_status is null or p_status not in ('active', 'suspended', 'cancelled') then
    raise exception 'Situação inválida.';
  end if;
  update public.company_contracts set status = p_status, updated_at = now() where company_id = p_company;
  if not found then raise exception 'Cadastre o contrato da empresa antes de alterar a situação.'; end if;
  return coalesce((select jsonb_agg(m.user_id) from public.company_memberships m
    where m.company_id = p_company
      and not exists (select 1 from public.platform_admins a where a.user_id = m.user_id)), '[]'::jsonb);
end;
$$;

-- Equipe passa a ser gerida só pela plataforma; empresas novas são criadas apenas pelo painel da plataforma.
revoke all on function public.set_company_user_role(uuid, text) from public, anon, authenticated;
revoke all on function public.link_company_technician(text, text) from public, anon, authenticated;
revoke all on function public.create_company_for_current_user(text, jsonb) from public, anon, authenticated;

revoke all on function public.platform_require_admin() from public, anon, authenticated;
revoke all on function public.platform_contract_json(public.company_contracts) from public, anon, authenticated;
revoke all on function public.reserve_company_user(uuid,uuid,text,text,text,text,uuid) from public, anon, authenticated;
revoke all on function public.authorize_company_user_change(uuid,uuid) from public, anon, authenticated;
revoke all on function public.check_company_user_change(uuid,uuid) from public, anon, authenticated;
revoke all on function public.remove_company_user(uuid,uuid) from public, anon, authenticated;
revoke all on function public.set_company_contract_status(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.reserve_company_user(uuid,uuid,text,text,text,text,uuid) to service_role;
grant execute on function public.check_company_user_change(uuid,uuid) to service_role;
grant execute on function public.remove_company_user(uuid,uuid) to service_role;
grant execute on function public.set_company_contract_status(uuid,uuid,text) to service_role;

revoke all on function public.platform_is_admin() from public, anon;
revoke all on function public.platform_save_contract(uuid, jsonb) from public, anon;
revoke all on function public.platform_create_company(text, jsonb, jsonb) from public, anon;
revoke all on function public.platform_list_companies() from public, anon;
revoke all on function public.platform_contract_attachment(uuid) from public, anon;
revoke all on function public.platform_list_company_users(uuid) from public, anon;
revoke all on function public.platform_set_user_role(uuid, text) from public, anon;
revoke all on function public.company_access_status() from public, anon;
revoke all on function public.manage_users_context() from public, anon;
grant execute on function public.platform_is_admin() to authenticated;
grant execute on function public.platform_save_contract(uuid, jsonb) to authenticated;
grant execute on function public.platform_create_company(text, jsonb, jsonb) to authenticated;
grant execute on function public.platform_list_companies() to authenticated;
grant execute on function public.platform_contract_attachment(uuid) to authenticated;
grant execute on function public.platform_list_company_users(uuid) to authenticated;
grant execute on function public.platform_set_user_role(uuid, text) to authenticated;
grant execute on function public.company_access_status() to authenticated;
grant execute on function public.manage_users_context() to authenticated;

commit;
