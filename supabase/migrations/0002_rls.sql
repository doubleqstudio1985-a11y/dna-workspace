-- Phân quyền khoá ở cơ sở dữ liệu. Giao diện chỉ ẩn nút cho gọn;
-- gọi thẳng API vẫn bị các luật dưới đây chặn.

create function private.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.active
  );
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.role = 'quan_tri'
  );
$$;

create function private.is_member(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (
    private.is_active() and exists (
      select 1 from public.project_members m
      where m.project_id = pid and m.user_id = auth.uid()
    )
  );
$$;

create function private.is_lead(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_admin() or (
    private.is_active() and exists (
      select 1 from public.project_members m
      where m.project_id = pid and m.user_id = auth.uid() and m.role = 'lead'
    )
  );
$$;

revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;
revoke execute on all functions in schema private from public;
grant execute on all functions in schema private to authenticated, service_role;

-- Bỏ quyền mặc định rồi cấp lại đúng những gì cần.
revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

grant select on public.profiles, public.projects, public.project_members,
  public.tasks, public.messages, public.proposals, public.activity,
  public.notifications, public.schedule_runs, public.ai_runs,
  public.app_settings, public.user_settings, public.push_subscriptions,
  public.reads, public.feedback, public.invites, public.invite_projects
  to authenticated;
grant update (full_name, role, active) on public.profiles to authenticated;
grant insert, update, delete on public.invites, public.invite_projects to authenticated;
grant insert, update on public.projects to authenticated;
grant insert, update, delete on public.project_members to authenticated;
grant insert, update, delete on public.tasks to authenticated;
grant insert (project_id, task_id, author_id, body, mentions) on public.messages to authenticated;
grant insert, update on public.reads to authenticated;
grant update (read_at, useful) on public.notifications to authenticated;
grant update on public.app_settings to authenticated;
grant insert, update on public.user_settings to authenticated;
grant insert, delete on public.push_subscriptions to authenticated;
grant insert (user_id, page, body) on public.feedback to authenticated;

alter table public.profiles enable row level security;
alter table public.invites enable row level security;
alter table public.invite_projects enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.tasks enable row level security;
alter table public.messages enable row level security;
alter table public.reads enable row level security;
alter table public.proposals enable row level security;
alter table public.activity enable row level security;
alter table public.notifications enable row level security;
alter table public.nudges enable row level security;
alter table public.schedule_runs enable row level security;
alter table public.ai_runs enable row level security;
alter table public.app_settings enable row level security;
alter table public.user_settings enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.google_connections enable row level security;
alter table public.feedback enable row level security;

-- profiles: người trong team thấy nhau; sửa tên mình; Quản trị sửa vai trò
-- (cột role/active được trigger guard_profile giữ).
create policy "doc_profiles" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_active()));
create policy "sua_profiles" on public.profiles for update to authenticated
  using ((select private.is_admin()) or (id = (select auth.uid()) and active))
  with check ((select private.is_admin()) or id = (select auth.uid()));

create policy "admin_invites" on public.invites for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admin_invite_projects" on public.invite_projects for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "doc_projects" on public.projects for select to authenticated
  using (private.is_member(id));
create policy "tao_projects" on public.projects for insert to authenticated
  with check ((select private.is_admin()));
create policy "sua_projects" on public.projects for update to authenticated
  using (private.is_lead(id)) with check (private.is_lead(id));

-- Lead thêm/bỏ Thành viên; chỉ Quản trị đặt Lead.
create policy "doc_members" on public.project_members for select to authenticated
  using (private.is_member(project_id));
create policy "them_members" on public.project_members for insert to authenticated
  with check (
    (select private.is_admin())
    or (private.is_lead(project_id) and role = 'thanh_vien')
  );
create policy "sua_members" on public.project_members for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "bo_members" on public.project_members for delete to authenticated
  using (
    (select private.is_admin())
    or (private.is_lead(project_id) and role = 'thanh_vien')
  );

-- tasks: PIC sửa được việc của mình, giới hạn cột/trạng thái ở trigger guard_task.
create policy "doc_tasks" on public.tasks for select to authenticated
  using (private.is_member(project_id));
create policy "tao_tasks" on public.tasks for insert to authenticated
  with check (private.is_lead(project_id));
create policy "sua_tasks" on public.tasks for update to authenticated
  using (
    private.is_lead(project_id)
    or (assignee_id = (select auth.uid()) and private.is_member(project_id))
  )
  with check (private.is_member(project_id));
create policy "xoa_tasks" on public.tasks for delete to authenticated
  using (private.is_lead(project_id));

create policy "doc_messages" on public.messages for select to authenticated
  using (private.is_member(project_id));
create policy "gui_messages" on public.messages for insert to authenticated
  with check (
    private.is_member(project_id)
    and author_id = (select auth.uid())
    and kind = 'user'
    and (task_id is null or exists (
      select 1 from public.tasks t
      where t.id = task_id and t.project_id = messages.project_id
    ))
  );

create policy "reads_cua_minh" on public.reads for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.is_member(project_id));

create policy "doc_proposals" on public.proposals for select to authenticated
  using (private.is_member(project_id));
create policy "doc_activity" on public.activity for select to authenticated
  using (private.is_member(project_id));

create policy "doc_notifications" on public.notifications for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_active()));
create policy "sua_notifications" on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "doc_schedule_runs" on public.schedule_runs for select to authenticated
  using ((select private.is_admin()));
create policy "doc_ai_runs" on public.ai_runs for select to authenticated
  using ((select private.is_admin()));

create policy "doc_app_settings" on public.app_settings for select to authenticated
  using ((select private.is_active()));
create policy "sua_app_settings" on public.app_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "user_settings_cua_minh" on public.user_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "push_cua_minh" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "gui_feedback" on public.feedback for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_active()));
create policy "doc_feedback" on public.feedback for select to authenticated
  using ((select private.is_admin()));

-- nudges, google_connections: không có policy và không cấp quyền, chỉ máy chủ dùng.
