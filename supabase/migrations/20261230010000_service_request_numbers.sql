-- Chamados com numero sequencial por empresa (CH-0001) e data de finalizacao para o TMA;
-- pagina publica do QR com o relatorio e as imagens de cada OS do equipamento.
begin;

alter table public.service_requests add column number integer;
update public.service_requests r set number = n.number
  from (select id, row_number() over (partition by company_id order by created_at, id) as number from public.service_requests) n
  where n.id = r.id;
alter table public.service_requests alter column number set not null;
alter table public.service_requests add constraint service_requests_company_number_key unique (company_id, number);

create or replace function public.service_request_json(p_request public.service_requests, p_payload jsonb)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_request.id, 'clientId', p_request.client_id, 'equipmentId', p_request.equipment_id,
    'equipmentName', p_request.equipment_name, 'description', p_request.description,
    'requesterName', p_request.requester_name, 'status', p_request.status,
    'orderId', p_request.order_id, 'response', p_request.response,
    'number', p_request.number,
    'createdAt', p_request.created_at, 'updatedAt', p_request.updated_at,
    'finishedAt', case
      when p_request.status = 'Recusado' then to_jsonb(p_request.updated_at)
      when p_request.status = 'OS gerada' then (select to_jsonb(coalesce(
          (select max((h->>'at')::timestamptz) from jsonb_array_elements(coalesce(o->'history', '[]'::jsonb)) h
            where h->>'description' like '%-> Finalizada' or h->>'description' like 'Check-out registrado%'),
          p_request.updated_at))
        from jsonb_array_elements(p_payload->'orders') o
        where o->>'id' = p_request.order_id and o->>'status' = 'Finalizada' limit 1)
    end,
    'orderCode', (select o->>'code' from jsonb_array_elements(p_payload->'orders') o
      where o->>'id' = p_request.order_id limit 1),
    'orderSituation', (select coalesce(o#>>'{details,situation}', o->>'status') from jsonb_array_elements(p_payload->'orders') o
      where o->>'id' = p_request.order_id limit 1)
  );
$$;

create or replace function public.open_service_request(p_company uuid, p_equipment text, p_description text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_member public.company_memberships;
  v_payload jsonb;
  v_equipment jsonb;
  v_request public.service_requests;
  v_description text := btrim(coalesce(p_description, ''));
  v_number integer;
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
  perform pg_advisory_xact_lock(hashtext('service_requests:' || p_company::text));
  select coalesce(max(number), 0) + 1 into v_number from public.service_requests where company_id = p_company;
  insert into public.service_requests(company_id,client_id,equipment_id,equipment_name,description,requested_by,requester_name,number)
    values (p_company, v_equipment->>'clientId', p_equipment, left(v_equipment->>'name', 1000), v_description, v_member.user_id,
      left(coalesce(nullif(btrim(v_member.display_name),''), (select email from auth.users where id = v_member.user_id), 'Usuário'), 200), v_number)
    returning * into v_request;
  return public.service_request_json(v_request, v_payload);
end;
$$;

create or replace function public.public_equipment(p_company uuid, p_equipment text)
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
      'number', case when jsonb_typeof(v_equipment->'number') = 'number' then v_equipment->'number' end,
      'clientName', case when v_equipment->>'unlinked' is null then
        (select c->>'name' from jsonb_array_elements(v_payload->'clients') c
          where c->>'id' = v_equipment->>'clientId' limit 1) end
    ),
    'history', coalesce((select jsonb_agg(h order by h->>'date' desc, h->>'code' desc) from (
      select jsonb_build_object(
        'id', o->>'id', 'code', o->>'code', 'date', o->>'date', 'type', o->>'type',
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

-- Public QR page: report and images of one service order of the equipment (no notes, amounts or signature).
create function public.public_equipment_order(p_company uuid, p_equipment text, p_order text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_payload jsonb;
  v_order jsonb;
begin
  if p_company is null or p_equipment is null or p_order is null
    or char_length(p_equipment) not between 1 and 200 or char_length(p_order) not between 1 and 200 then
    return null;
  end if;
  select payload into v_payload from public.company_data where company_id = p_company;
  if v_payload is null or not exists (select 1 from jsonb_array_elements(v_payload->'equipment') e where e->>'id' = p_equipment) then
    return null;
  end if;
  select o into v_order from jsonb_array_elements(v_payload->'orders') o
    where o->>'id' = p_order
      and (o->>'equipmentId' = p_equipment or coalesce(o#>'{details,equipmentIds}', '[]'::jsonb) ? p_equipment)
    limit 1;
  if v_order is null then return null; end if;
  return jsonb_build_object(
    'id', v_order->>'id', 'code', v_order->>'code', 'date', v_order->>'date', 'type', v_order->>'type',
    'situation', coalesce(v_order#>>'{details,situation}', v_order->>'status'),
    'technician', v_order->>'technician',
    'report', coalesce(v_order#>>'{details,report}', ''),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', f->>'id', 'name', f->>'name', 'data', f->>'data') order by f->>'at')
      from jsonb_array_elements(coalesce(v_order#>'{details,attachments}', '[]'::jsonb)) f
      where f->>'mime' in ('image/png','image/jpeg','image/webp')
        and f->>'data' like 'data:image/%'), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.public_equipment_order(uuid,text,text) from public;
grant execute on function public.public_equipment_order(uuid,text,text) to anon, authenticated;

commit;