-- Pagina publica do QR: qualquer pessoa ve os chamados do equipamento (numero, motivo, abertura,
-- finalizacao e OS gerada) para acompanhar o TMA. Nome de quem abriu, resposta interna e ids
-- ficam ocultos para quem nao e da equipe nem da academia dona; abrir chamado continua exigindo login.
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
  if not v_can_open then
    select coalesce(jsonb_agg(
        public.service_request_json(r, v_payload)
          || jsonb_build_object('clientId', '', 'requesterName', null, 'response', null, 'orderId', null)
        order by r.created_at desc), '[]'::jsonb)
      into v_requests
      from (select * from public.service_requests r
        where r.company_id = p_company and r.equipment_id = p_equipment
          and r.client_id is not distinct from v_equipment->>'clientId'
        order by r.created_at desc limit 20) r;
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
