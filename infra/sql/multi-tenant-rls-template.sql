-- =============================================================================
-- TEMPLATE DE REFERÊNCIA — Isolamento multi-tenant com RLS (Supabase/PostgreSQL)
-- -----------------------------------------------------------------------------
-- Modelo: cada linha de negócio pertence a uma empresa (empresa_id). O vínculo
-- usuário -> empresa fica em public.profiles (1:1 com auth.users). As políticas
-- RLS comparam empresa_id com a empresa do usuário autenticado (auth.uid()).
--
-- Arquivos no Storage seguem o caminho  {empresa_id}/...  dentro do bucket, e
-- as políticas de storage.objects validam a primeira pasta do caminho.
--
-- Este arquivo é idempotente onde possível, mas é um TEMPLATE: adapte nomes e
-- regras antes de aplicar. Aplicar com:
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     < sql/multi-tenant-rls-template.sql
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Empresas (tenants)
-- -----------------------------------------------------------------------------
create table if not exists public.empresas (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,
  documento   text unique,
  ativo       boolean not null default true,
  created_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2. Perfis — vínculo auth.users -> empresa + papel
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  empresa_id  uuid not null references public.empresas (id) on delete restrict,
  nome        text,
  papel       text not null default 'tecnico'
              check (papel in ('owner', 'admin', 'tecnico', 'cliente')),
  created_at  timestamptz not null default now()
);
create index if not exists profiles_empresa_id_idx on public.profiles (empresa_id);

-- -----------------------------------------------------------------------------
-- 3. Funções auxiliares (SECURITY DEFINER evita recursão de RLS em profiles)
--    search_path vazio + nomes qualificados = proteção contra search_path hijack
-- -----------------------------------------------------------------------------
create or replace function public.current_empresa_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.empresa_id
  from public.profiles p
  join public.empresas e on e.id = p.empresa_id and e.ativo
  where p.id = auth.uid()
$$;

create or replace function public.current_papel()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.papel from public.profiles p where p.id = auth.uid()
$$;

revoke all on function public.current_empresa_id() from public, anon;
revoke all on function public.current_papel() from public, anon;
grant execute on function public.current_empresa_id() to authenticated, service_role;
grant execute on function public.current_papel() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Tabelas de negócio — todas com empresa_id NOT NULL
--    O default preenche empresa_id automaticamente no INSERT do usuário.
-- -----------------------------------------------------------------------------
create table if not exists public.maquinas (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null default public.current_empresa_id()
               references public.empresas (id) on delete cascade,
  descricao    text not null,
  marca        text,
  modelo       text,
  numero_serie text,
  created_at   timestamptz not null default now()
);

create table if not exists public.agendamentos (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null default public.current_empresa_id()
               references public.empresas (id) on delete cascade,
  maquina_id   uuid references public.maquinas (id) on delete set null,
  tecnico_id   uuid references public.profiles (id) on delete set null,
  agendado_para timestamptz not null,
  status       text not null default 'agendado'
               check (status in ('agendado', 'em_andamento', 'concluido', 'cancelado')),
  observacoes  text,
  created_at   timestamptz not null default now()
);

create table if not exists public.manuais (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null default public.current_empresa_id()
               references public.empresas (id) on delete cascade,
  maquina_id   uuid references public.maquinas (id) on delete cascade,
  titulo       text not null,
  -- Caminho no bucket "midias": {empresa_id}/manuais/<arquivo>.pdf
  storage_path text not null,
  created_at   timestamptz not null default now(),
  constraint manuais_storage_path_da_empresa
    check (split_part(storage_path, '/', 1) = empresa_id::text)
);

-- Índices por empresa_id (todas as políticas filtram por essa coluna)
create index if not exists maquinas_empresa_id_idx     on public.maquinas (empresa_id);
create index if not exists agendamentos_empresa_id_idx on public.agendamentos (empresa_id, agendado_para);
create index if not exists manuais_empresa_id_idx      on public.manuais (empresa_id);

-- -----------------------------------------------------------------------------
-- 5. RLS — habilitar e FORÇAR (vale até para o dono da tabela)
--    service_role continua ignorando RLS (BYPASSRLS) para rotinas de backend.
-- -----------------------------------------------------------------------------
alter table public.empresas     enable row level security;
alter table public.profiles     enable row level security;
alter table public.maquinas     enable row level security;
alter table public.agendamentos enable row level security;
alter table public.manuais      enable row level security;

alter table public.empresas     force row level security;
alter table public.profiles     force row level security;
alter table public.maquinas     force row level security;
alter table public.agendamentos force row level security;
alter table public.manuais      force row level security;

-- Nada é acessível para usuários não autenticados
revoke all on public.empresas, public.profiles, public.maquinas,
              public.agendamentos, public.manuais from anon;
grant select, insert, update, delete on public.maquinas, public.agendamentos,
              public.manuais to authenticated;
grant select on public.empresas, public.profiles to authenticated;

-- Empresas: o usuário enxerga apenas a própria empresa (escrita só via backend)
drop policy if exists empresas_select on public.empresas;
create policy empresas_select on public.empresas
  for select to authenticated
  using (id = (select public.current_empresa_id()));

-- Profiles: vê colegas da mesma empresa; empresa/papel só mudam via service_role
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (empresa_id = (select public.current_empresa_id()));

-- Políticas padrão das tabelas de negócio.
-- "(select ...)" faz o Postgres avaliar a função uma vez por consulta (initPlan).
do $$
declare
  t text;
begin
  foreach t in array array['maquinas', 'agendamentos', 'manuais'] loop
    execute format('drop policy if exists %1$s_select on public.%1$I', t);
    execute format($p$
      create policy %1$s_select on public.%1$I
        for select to authenticated
        using (empresa_id = (select public.current_empresa_id()))
    $p$, t);

    execute format('drop policy if exists %1$s_insert on public.%1$I', t);
    execute format($p$
      create policy %1$s_insert on public.%1$I
        for insert to authenticated
        with check (empresa_id = (select public.current_empresa_id()))
    $p$, t);

    -- WITH CHECK impede "mover" a linha para outra empresa
    execute format('drop policy if exists %1$s_update on public.%1$I', t);
    execute format($p$
      create policy %1$s_update on public.%1$I
        for update to authenticated
        using (empresa_id = (select public.current_empresa_id()))
        with check (empresa_id = (select public.current_empresa_id()))
    $p$, t);

    -- Exclusão restrita a owner/admin da empresa
    execute format('drop policy if exists %1$s_delete on public.%1$I', t);
    execute format($p$
      create policy %1$s_delete on public.%1$I
        for delete to authenticated
        using (
          empresa_id = (select public.current_empresa_id())
          and (select public.current_papel()) in ('owner', 'admin')
        )
    $p$, t);
  end loop;
end
$$;

-- Técnico só altera agendamentos atribuídos a ele (política RESTRITIVA: soma
-- com as permissivas acima via AND).
drop policy if exists agendamentos_update_tecnico on public.agendamentos;
create policy agendamentos_update_tecnico on public.agendamentos
  as restrictive
  for update to authenticated
  using (
    (select public.current_papel()) in ('owner', 'admin')
    or tecnico_id = (select auth.uid())
  );

-- -----------------------------------------------------------------------------
-- 6. Storage — bucket privado "midias" (PDFs, fotos, vídeos) no Cloudflare R2
--    Caminho obrigatório: {empresa_id}/<subpasta>/<arquivo>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'midias', 'midias', false, 52428800,
  array[
    'application/pdf',
    'image/jpeg', 'image/png', 'image/webp',
    'video/mp4', 'video/webm', 'video/quicktime'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists midias_select on storage.objects;
create policy midias_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.current_empresa_id())::text
  );

drop policy if exists midias_insert on storage.objects;
create policy midias_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.current_empresa_id())::text
  );

-- Upsert/rename: origem E destino precisam estar na pasta da empresa
drop policy if exists midias_update on storage.objects;
create policy midias_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.current_empresa_id())::text
  )
  with check (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.current_empresa_id())::text
  );

drop policy if exists midias_delete on storage.objects;
create policy midias_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.current_empresa_id())::text
    and (select public.current_papel()) in ('owner', 'admin')
  );

commit;

-- -----------------------------------------------------------------------------
-- Teste rápido de isolamento (rode manualmente, trocando o UUID do usuário):
--   begin;
--   set local role authenticated;
--   select set_config('request.jwt.claims',
--     '{"sub":"<uuid-do-usuario>","role":"authenticated"}', true);
--   select count(*) from public.maquinas;   -- só máquinas da empresa dele
--   rollback;
-- -----------------------------------------------------------------------------
