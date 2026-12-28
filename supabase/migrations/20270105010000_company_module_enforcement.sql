-- Reforço no servidor dos módulos liberados por contrato.
-- Os dados da empresa ficam num único documento (company_data.payload). Cada parte pertence aos módulos que podem
-- gravá-la; quando nenhum deles está liberado, qualquer gravação feita por um usuário (painel, app do técnico ou
-- portal da academia) mantém a versão salva daquela parte. Chamados, app do técnico e portal da academia exigem Operação.
-- Mantenha a lista igual a moduleDataWriters em app/src/modules.ts.
begin;

create function public.company_module_data_keys()
returns table (data_key text, writers text[])
language sql immutable set search_path = ''
as $$
  values
    ('orders', array['operation']), ('quotes', array['operation']), ('salesOrders', array['operation']),
    ('maintenanceContracts', array['operation']),
    ('expenses', array['operation', 'finance']), ('outgoingInvoices', array['operation', 'finance']),
    ('serviceInvoices', array['operation', 'finance']), ('contractCharges', array['operation', 'finance']),
    ('finance', array['finance']),
    ('clients', array['registry', 'operation', 'finance']), ('equipment', array['registry', 'operation', 'finance']),
    ('equipmentBrands', array['registry', 'operation', 'finance']), ('equipmentModels', array['registry', 'operation', 'finance']),
    ('supplierEquipment', array['registry', 'operation', 'finance']), ('products', array['registry', 'operation', 'finance']),
    ('services', array['registry', 'operation', 'finance']), ('movements', array['registry', 'operation', 'finance']),
    ('inventory', array['registry', 'operation', 'finance']), ('questionnaires', array['registry', 'operation', 'finance']),
    ('orderTypeQuestionnaires', array['registry', 'operation', 'finance']),
    ('maintenanceEquipmentTypes', array['registry', 'operation', 'finance'])
$$;

-- Empresas sem contrato (dados antigos) mantêm todos os módulos.
create function public.company_has_module(p_company uuid, p_module text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p_module = any(k.modules) from public.company_contracts k where k.company_id = p_company), true)
$$;

create function public.require_member_module(p_module text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_company uuid;
begin
  select m.company_id into v_company from public.company_memberships m
    where m.user_id = auth.uid() order by m.created_at limit 1;
  if v_company is not null and not public.company_has_module(v_company, p_module) then
    raise exception using errcode = '42501', message = format('O módulo %s não está liberado no contrato da empresa.',
      case p_module when 'operation' then 'Operação' when 'registry' then 'Cadastros'
        when 'finance' then 'Financeiro' when 'admin' then 'Administração' else p_module end);
  end if;
end;
$$;

-- Roda antes das demais validações (ordem alfabética dos gatilhos), que assim enxergam os dados já restaurados.
create function public.enforce_company_modules()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_modules text[];
  v_key record;
begin
  -- Manutenção pelo servidor (sem usuário logado) não passa pelo contrato.
  if (select auth.uid()) is null then
    return new;
  end if;
  select k.modules into v_modules from public.company_contracts k where k.company_id = new.company_id;
  if not found then
    return new;
  end if;
  for v_key in select * from public.company_module_data_keys() loop
    if not (v_key.writers && v_modules) then
      if old.payload ? v_key.data_key then
        new.payload := jsonb_set(new.payload, array[v_key.data_key], old.payload -> v_key.data_key);
      else
        new.payload := new.payload - v_key.data_key;
      end if;
    end if;
  end loop;
  return new;
end;
$$;

create trigger a00_enforce_company_modules
before update of payload on public.company_data
for each row execute function public.enforce_company_modules();

create function public.enforce_service_request_module()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not public.company_has_module(new.company_id, 'operation') then
    raise exception using errcode = '42501', message = 'O módulo Operação não está liberado no contrato da empresa.';
  end if;
  return new;
end;
$$;

create trigger enforce_service_request_module
before insert or update on public.service_requests
for each row execute function public.enforce_service_request_module();

-- App do técnico e portal da academia fazem parte da Operação.
alter function public.mobile_company_data() rename to mobile_company_data_base;
revoke all on function public.mobile_company_data_base() from public, anon, authenticated;
create function public.mobile_company_data()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_member_module('operation');
  return public.mobile_company_data_base();
end;
$$;

alter function public.client_portal_data() rename to client_portal_data_base;
revoke all on function public.client_portal_data_base() from public, anon, authenticated;
create function public.client_portal_data()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_member_module('operation');
  return public.client_portal_data_base();
end;
$$;

revoke all on function public.company_module_data_keys() from public, anon, authenticated;
revoke all on function public.company_has_module(uuid, text) from public, anon, authenticated;
revoke all on function public.require_member_module(text) from public, anon, authenticated;
revoke all on function public.enforce_company_modules() from public, anon, authenticated;
revoke all on function public.enforce_service_request_module() from public, anon, authenticated;
revoke all on function public.mobile_company_data() from public, anon;
grant execute on function public.mobile_company_data() to authenticated;
revoke all on function public.client_portal_data() from public, anon;
grant execute on function public.client_portal_data() to authenticated;

commit;
