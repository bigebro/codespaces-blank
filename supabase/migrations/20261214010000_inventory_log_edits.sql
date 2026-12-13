-- Owner edits of past inventory_logs rows: change log + owner-only UPDATE on inventory_logs. Additive only.
create table if not exists public.inventory_log_edits (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  log_id uuid not null,
  field text not null,
  old_value text,
  new_value text,
  edited_by uuid,
  edited_by_email text,
  edited_at timestamptz not null default now()
);

create index if not exists inventory_log_edits_client_log_idx
  on public.inventory_log_edits (client_id, log_id, edited_at desc);

alter table public.inventory_log_edits enable row level security;

-- Owner reads own client's change log. No insert/update/delete policy: only the server route (service role) writes.
drop policy if exists "Owner reads inventory log edits" on public.inventory_log_edits;
create policy "Owner reads inventory log edits"
on public.inventory_log_edits for select to authenticated
using (
  client_id = public.get_current_client_id()
  and exists (select 1 from public.profiles where id = auth.uid() and role = 'owner')
);

-- Staff (non-owner) cannot UPDATE inventory_logs from the browser. Restrictive, so it narrows the existing tenant policy.
drop policy if exists "Only owner updates inventory logs" on public.inventory_logs;
create policy "Only owner updates inventory logs"
on public.inventory_logs as restrictive for update to authenticated
using (exists (select 1 from public.profiles where id = auth.uid() and role = 'owner'))
with check (exists (select 1 from public.profiles where id = auth.uid() and role = 'owner'));
