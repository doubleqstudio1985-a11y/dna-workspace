-- Chat riêng giữa mỗi người và AI ở trang Hôm nay.

create table public.assistant_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('user', 'ai')),
  body text not null check (length(body) between 1 and 8000),
  widgets jsonb not null default '[]',
  created_at timestamptz not null default clock_timestamp()
);
create index on public.assistant_messages (user_id, created_at desc);

-- Chỉ máy chủ ghi; chỉ chủ nhân đọc, kể cả Quản trị cũng không xem được của người khác.
revoke all on public.assistant_messages from anon, authenticated;
grant all on public.assistant_messages to service_role;
grant select on public.assistant_messages to authenticated;
alter table public.assistant_messages enable row level security;
create policy "doc_tro_ly" on public.assistant_messages for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_active()));

-- Thẻ soạn trong chat riêng có owner_id: chỉ người đó thấy và bấm được.
alter table public.proposals
  add column owner_id uuid references public.profiles (id) on delete cascade,
  add column assistant_message_id uuid references public.assistant_messages (id) on delete cascade,
  alter column project_id drop not null,
  drop constraint proposals_kind_check,
  add constraint proposals_kind_check
    check (kind in ('tao_viec', 'sua_viec', 'them_nguoi', 'production', 'tao_du_an')),
  add constraint proposals_scope_check check (
    case when kind = 'tao_du_an' then project_id is null and owner_id is not null
         else project_id is not null end),
  add constraint proposals_owner_check check ((owner_id is null) = (assistant_message_id is null));
create index on public.proposals (owner_id, created_at desc) where owner_id is not null;

drop policy "doc_proposals" on public.proposals;
create policy "doc_proposals" on public.proposals for select to authenticated using (
  (owner_id is null or owner_id = (select auth.uid()))
  and (select private.is_active())
  and (project_id is null or private.is_member(project_id))
);

create or replace function private.claim_proposal(p_id uuid, p_status text, p_batch uuid)
returns public.proposals
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  select * into v from public.proposals where id = p_id for update;
  if not found or not private.is_active()
     or (v.owner_id is not null and v.owner_id <> auth.uid())
     or (v.project_id is not null and not private.is_member(v.project_id)) then
    raise exception 'Không tìm thấy thẻ' using errcode = 'P0001';
  end if;
  -- Bỏ qua thẻ của chính mình thì không cần quyền gì thêm.
  if not (p_status = 'bo_qua' and v.owner_id is not null) then
    if v.kind = 'tao_du_an' and not private.is_admin() then
      raise exception 'Chỉ Quản trị tạo được dự án' using errcode = '42501';
    end if;
    if v.kind in ('tao_viec', 'them_nguoi', 'production') and not private.is_lead(v.project_id) then
      raise exception 'Chỉ Lead dự án bấm được thẻ này' using errcode = '42501';
    end if;
    if v.kind = 'sua_viec' and not private.is_lead(v.project_id) and not exists (
      select 1 from public.tasks where id = (v.payload ->> 'task_id')::uuid
        and assignee_id = auth.uid()
    ) then
      raise exception 'Bạn không phụ trách việc này' using errcode = '42501';
    end if;
  end if;
  if v.status <> 'cho' then
    raise exception 'Thẻ này đã được xử lý' using errcode = 'P0001';
  end if;
  update public.proposals
  set status = p_status, batch_id = p_batch, decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  return v;
end $$;

-- Bấm thẻ tạo dự án. Dự án mang luôn id của thẻ, nhờ vậy thẻ dẫn thẳng tới dự án.
-- Chạy bằng quyền người bấm nên RLS vẫn áp dụng. Muốn bỏ thì lưu trữ dự án.
create function public.apply_project(p_id uuid, p_name text, p_client text) returns uuid
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  v := private.claim_proposal(p_id, 'da_lam', null);
  if v.kind <> 'tao_du_an' then
    raise exception 'Sai loại thẻ' using errcode = 'P0001';
  end if;
  insert into public.projects (id, name, client, created_by)
  values (v.id, p_name, coalesce(p_client, ''), auth.uid());
  insert into public.project_members (project_id, user_id, role) values (v.id, auth.uid(), 'lead');
  return v.id;
end $$;
revoke execute on function public.apply_project(uuid, text, text) from public, anon;
grant execute on function public.apply_project(uuid, text, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.assistant_messages;
  end if;
end $$;
