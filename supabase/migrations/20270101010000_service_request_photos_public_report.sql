-- Fotos no chamado aberto pela academia (ate 3 imagens) e relatorio completo da OS na pagina do QR:
-- questionarios/check list respondidos pelo tecnico, pecas e servicos (sem valores), check-in/check-out e fotos.
begin;

alter table public.service_requests add column photos jsonb not null default '[]'::jsonb
  check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 3);

-- As listas so trazem a quantidade; as imagens sao carregadas sob demanda por service_request_photos.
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
    'photoCount', jsonb_array_length(p_request.photos),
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

drop function public.open_service_request(uuid,text,text);
create function public.open_service_request(p_company uuid, p_equipment text, p_description text, p_photos jsonb default '[]'::jsonb)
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
  v_photos jsonb := coalesce(p_photos, '[]'::jsonb);
  v_clean jsonb;
begin
  select * into v_member from public.company_memberships
    where user_id = auth.uid() and company_id = p_company;
  if v_member.user_id is null or v_member.role not in ('owner','admin','client') then
    raise exception using errcode = '42501', message = 'Entre com o usuário da academia para abrir chamados.';
  end if;
  if char_length(v_description) not between 5 and 2000 then
    raise exception 'Descreva o problema com 5 a 2000 caracteres.';
  end if;
  if jsonb_typeof(v_photos) <> 'array' or jsonb_array_length(v_photos) > 3 then
    raise exception 'Envie no máximo 3 fotos.';
  end if;
  if exists (select 1 from jsonb_array_elements(v_photos) p
    where jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'data') <> 'string'
      or char_length(p->>'data') > 800000
      or p->>'data' !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
      or char_length(split_part(p->>'data', ',', 2)) * 3 / 4 not between 1 and 500000) then
    raise exception 'Foto inválida. Envie imagens JPG, PNG ou WebP de até 500 KB.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid()::text,
      'name', left(coalesce(nullif(btrim(p->>'name'), ''), 'foto.jpg'), 200),
      'mime', substring(p->>'data' from '^data:(image/[a-z]+);'),
      'size', char_length(split_part(p->>'data', ',', 2)) * 3 / 4,
      'data', p->>'data',
      'at', now()) order by ord), '[]'::jsonb)
    into v_clean from jsonb_array_elements(v_photos) with ordinality x(p, ord);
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
  insert into public.service_requests(company_id,client_id,equipment_id,equipment_name,description,requested_by,requester_name,number,photos)
    values (p_company, v_equipment->>'clientId', p_equipment, left(v_equipment->>'name', 1000), v_description, v_member.user_id,
      left(coalesce(nullif(btrim(v_member.display_name),''), (select email from auth.users where id = v_member.user_id), 'Usuário'), 200),
      v_number, v_clean)
    returning * into v_request;
  return public.service_request_json(v_request, v_payload);
end;
$$;

-- Fotos do chamado: equipe (dono/administrador) e a academia dona do chamado.
create function public.service_request_photos(p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_request public.service_requests;
  v_member public.company_memberships;
begin
  select * into v_request from public.service_requests where id = p_id;
  if v_request.id is null then raise exception 'Chamado não encontrado.'; end if;
  select * into v_member from public.company_memberships
    where user_id = auth.uid() and company_id = v_request.company_id;
  if v_member.user_id is null or not (v_member.role in ('owner','admin')
    or (v_member.role = 'client' and v_member.client_id = v_request.client_id)) then
    raise exception using errcode = '42501', message = 'Acesso restrito às fotos deste chamado.';
  end if;
  return v_request.photos;
end;
$$;

-- Relatorio publico da OS: tudo o que o tecnico registrou no atendimento deste equipamento,
-- sem observacoes internas, valores, assinaturas ou respostas de outros equipamentos da mesma OS.
create or replace function public.public_equipment_order(p_company uuid, p_equipment text, p_order text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_payload jsonb;
  v_order jsonb;
  v_lists jsonb;
  v_other text[];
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
  v_lists := coalesce(v_order#>'{details,checklists}', '[]'::jsonb);
  -- Fotos respondidas nos questionarios de outros equipamentos da mesma OS nao aparecem aqui.
  select coalesce(array_agg(photo), '{}') into v_other from (
    select q->>'answer' as photo from jsonb_array_elements(v_lists) c cross join jsonb_array_elements(c->'questions') q
      where coalesce(c->>'equipmentId', '') not in ('', p_equipment) and q->>'kind' = 'Foto' and jsonb_typeof(q->'answer') = 'string'
    union all
    select q->>'justificationPhotoId' from jsonb_array_elements(v_lists) c cross join jsonb_array_elements(c->'questions') q
      where coalesce(c->>'equipmentId', '') not in ('', p_equipment) and coalesce(q->>'justificationPhotoId', '') <> ''
  ) photos;
  return jsonb_build_object(
    'id', v_order->>'id', 'code', v_order->>'code', 'date', v_order->>'date', 'type', v_order->>'type',
    'situation', coalesce(v_order#>>'{details,situation}', v_order->>'status'),
    'technician', v_order->>'technician',
    'report', coalesce(v_order#>>'{details,report}', ''),
    'startedAt', (select min(a->>'at') from jsonb_array_elements(coalesce(v_order#>'{details,activities}', '[]'::jsonb)) a
      where a->>'kind' = 'Check-in'),
    'finishedAt', (select max(a->>'at') from jsonb_array_elements(coalesce(v_order#>'{details,activities}', '[]'::jsonb)) a
      where a->>'kind' = 'Check-out'),
    'checklists', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c->>'id', 'title', c->>'title',
        'questions', coalesce((select jsonb_agg(jsonb_build_object(
            'id', q->>'id', 'label', q->>'label', 'kind', q->>'kind',
            'answer', case when q->>'kind' = 'Assinatura' then '""'::jsonb else coalesce(q->'answer', '""'::jsonb) end,
            'justification', coalesce(q->>'justification', ''),
            'justificationPhotoId', coalesce(q->>'justificationPhotoId', ''),
            'signed', s.signed
          ) order by qord)
          from jsonb_array_elements(c->'questions') with ordinality qq(q, qord)
          cross join lateral (select q->>'kind' = 'Assinatura' and case when q ? 'signature' then jsonb_typeof(q->'signature') = 'object'
              else jsonb_typeof(v_order#>'{details,signature}') = 'object' end as signed) s
          where coalesce((c#>>'{display,showUnanswered}')::boolean, true) or s.signed
            or (q->>'kind' <> 'Assinatura' and coalesce(q->'answer', '""'::jsonb) not in ('""'::jsonb, '[]'::jsonb))), '[]'::jsonb)
      ) order by cord)
      from jsonb_array_elements(v_lists) with ordinality cc(c, cord)
      where coalesce(c->>'equipmentId', '') in ('', p_equipment)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i->>'name', 'quantity', i->'quantity'))
      from jsonb_array_elements(coalesce(v_order#>'{details,items}', '[]'::jsonb)) i), '[]'::jsonb),
    'images', coalesce((select jsonb_agg(jsonb_build_object('id', f->>'id', 'name', f->>'name', 'data', f->>'data') order by f->>'at')
      from jsonb_array_elements(coalesce(v_order#>'{details,attachments}', '[]'::jsonb)) f
      where f->>'mime' in ('image/png','image/jpeg','image/webp')
        and f->>'data' like 'data:image/%'
        and not (f->>'id' = any(v_other))), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.open_service_request(uuid,text,text,jsonb) from public, anon;
grant execute on function public.open_service_request(uuid,text,text,jsonb) to authenticated;
revoke all on function public.service_request_photos(uuid) from public, anon;
grant execute on function public.service_request_photos(uuid) to authenticated;

commit;
