-- Estado das notificações do sininho (lida / excluída), por usuário e empresa.
-- As notificações são calculadas no app (visitas de manutenção a agendar e chamados das academias);
-- aqui fica apenas o que cada usuário já leu ou excluiu, para sincronizar entre aparelhos.
create table public.notification_states (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 200),
  read_at timestamptz,
  dismissed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, company_id, key)
);

alter table public.notification_states enable row level security;

create policy "notification states of the current team member"
  on public.notification_states
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.company_memberships m
      where m.user_id = (select auth.uid())
        and m.company_id = notification_states.company_id
        and m.role <> 'client'
    )
  );

revoke all on public.notification_states from public, anon;
grant select, insert, update, delete on public.notification_states to authenticated;
