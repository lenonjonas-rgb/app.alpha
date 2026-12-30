-- Armazenamento privado dos vídeos das OS, separado por empresa (primeira pasta = company_id).
-- Fica fora de 20270107010000 porque o schema storage só existe no Supabase.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-media', 'order-media', false, 52428800, array['video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists order_media_member_read on storage.objects;
create policy order_media_member_read on storage.objects for select to authenticated using (
  bucket_id = 'order-media' and exists (
    select 1 from public.company_memberships m
    where m.user_id = auth.uid() and m.role in ('owner','admin','manager','technician')
      and m.company_id::text = (storage.foldername(name))[1]));

drop policy if exists order_media_member_insert on storage.objects;
create policy order_media_member_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'order-media' and exists (
    select 1 from public.company_memberships m
    where m.user_id = auth.uid() and m.role in ('owner','admin','manager','technician')
      and m.company_id::text = (storage.foldername(name))[1]));

commit;
