-- Vídeos das OS: limite sobe de 50 MB para 100 MB (bucket e validação do app do técnico).
begin;

-- O schema storage só existe no Supabase; ambientes de teste isolados podem não tê-lo.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    update storage.buckets set file_size_limit = 104857600 where id = 'order-media';
  end if;
end $$;

-- Reaplica a função existente trocando somente o limite, sem duplicar o corpo inteiro.
do $$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p
  where p.oid = 'public.mobile_update_order_without_service_distance'::regproc;
  if position('not between 1 and 52428800' in v_def) = 0 then
    if position('not between 1 and 104857600' in v_def) > 0 then return; end if;
    raise exception 'Limite de vídeo não encontrado em mobile_update_order_without_service_distance.';
  end if;
  v_def := replace(v_def, 'not between 1 and 52428800', 'not between 1 and 104857600');
  v_def := replace(v_def, 'Limite de 50 MB por vídeo', 'Limite de 100 MB por vídeo');
  execute v_def;
end $$;

commit;
