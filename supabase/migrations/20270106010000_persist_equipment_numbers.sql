-- Grava no servidor a numeração de equipamentos por academia (01, 02...) para dados ainda na numeração global antiga.
-- Mesma regra de numberEquipment (app/src/domain.ts): por academia, unidades vinculadas primeiro, na ordem do número
-- antigo e depois da lista; as desvinculadas recebem os números seguintes. O código permanente (EQ-xxxxx) não muda.
-- Só afeta documentos sem settings.equipmentSequences; rodar de novo não altera nada.
begin;

with legacy as (
  select company_id, payload from public.company_data
  where jsonb_typeof(payload -> 'settings') = 'object' and not (payload -> 'settings' ? 'equipmentSequences')
), units as (
  select l.company_id, e.value as unit, e.ordinality as position,
    row_number() over (
      partition by l.company_id, e.value ->> 'clientId'
      order by
        case when e.value -> 'unlinked' is null or e.value -> 'unlinked' in ('false'::jsonb, 'null'::jsonb, '""'::jsonb, '0'::jsonb) then 0 else 1 end,
        case when jsonb_typeof(e.value -> 'number') = 'number' then (e.value ->> 'number')::numeric end nulls last,
        e.ordinality
    ) as number
  from legacy l, jsonb_array_elements(l.payload -> 'equipment') with ordinality e
), renumbered as (
  select company_id,
    jsonb_agg(jsonb_set(unit, '{number}', to_jsonb(number)) order by position) as equipment
  from units group by company_id
), sequences as (
  select company_id, jsonb_object_agg(client_id, last_number) as sequences
  from (select company_id, unit ->> 'clientId' as client_id, max(number) as last_number from units group by 1, 2) s
  group by company_id
)
update public.company_data d
set payload = jsonb_set(
      jsonb_set(d.payload, '{equipment}', coalesce(r.equipment, '[]'::jsonb)),
      '{settings,equipmentSequences}', coalesce(s.sequences, '{}'::jsonb)),
    revision = d.revision + 1,
    updated_at = now()
from legacy l
left join renumbered r on r.company_id = l.company_id
left join sequences s on s.company_id = l.company_id
where d.company_id = l.company_id;

commit;
