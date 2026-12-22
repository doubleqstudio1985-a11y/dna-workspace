-- Trigger và hàm nghiệp vụ.

-- 1. Đăng nhập lần đầu: chỉ nhận Google + @dna.vn + có trong danh sách mời.
--    Lỗi ở đây huỷ luôn việc tạo tài khoản, nên người lạ không để lại dòng nào.
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_invite public.invites;
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', '') <> 'google' then
    raise exception 'Chỉ đăng nhập bằng Google' using errcode = 'P0001';
  end if;
  if right(v_email, 7) <> '@dna.vn' then
    raise exception 'Email không thuộc dna.vn' using errcode = 'P0001';
  end if;
  select * into v_invite from public.invites where email = v_email;
  if not found then
    raise exception 'Email chưa được mời' using errcode = 'P0001';
  end if;

  insert into public.profiles (id, email, full_name, avatar_url, role)
  values (
    new.id, v_email,
    coalesce(nullif(v_invite.full_name, ''), new.raw_user_meta_data ->> 'full_name',
             split_part(v_email, '@', 1)),
    new.raw_user_meta_data ->> 'avatar_url',
    v_invite.role
  );
  insert into public.user_settings (user_id) values (new.id);
  insert into public.project_members (project_id, user_id, role)
  select project_id, new.id, role from public.invite_projects
  where invite_id = v_invite.id;

  -- Việc đang ghi tên họ thì tự gắn vào tài khoản.
  if v_invite.full_name <> '' then
    update public.tasks t set assignee_id = new.id, assignee_label = ''
    where t.assignee_id is null
      and lower(trim(t.assignee_label)) = lower(trim(v_invite.full_name))
      and exists (select 1 from public.invite_projects ip
                  where ip.invite_id = v_invite.id and ip.project_id = t.project_id);
  end if;

  update public.invites set accepted_at = now() where id = v_invite.id;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- 2. Giữ cột nhạy cảm. Các trigger guard_* chạy bằng quyền người gọi:
--    current_user = 'authenticated' là người dùng thật; máy chủ và hàm
--    security definer có current_user khác nên được bỏ qua.
create function private.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not private.is_admin()
     and (new.role, new.active) is distinct from (old.role, old.active) then
    raise exception 'Chỉ Quản trị đổi được vai trò' using errcode = '42501';
  end if;
  if old.role = 'quan_tri' and old.active
     and (new.role <> 'quan_tri' or not new.active)
     and not private.other_admin_exists(old.id) then
    raise exception 'Phải còn ít nhất một Quản trị' using errcode = 'P0001';
  end if;
  return new;
end $$;

create function private.other_admin_exists(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id <> uid and role = 'quan_tri' and active);
$$;

create trigger guard_profile before update on public.profiles
  for each row execute function private.guard_profile();

create function private.guard_project() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and not private.is_admin()
     and new.archived is distinct from old.archived then
    raise exception 'Chỉ Quản trị lưu trữ được dự án' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard_project before update on public.projects
  for each row execute function private.guard_project();

create function private.is_project_user(pid uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members
                 where project_id = pid and user_id = uid);
$$;

create function private.guard_task() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
      new.created_at := now();
      new.review := null;
      new.review_status := '';
      new.production_url := null;
    else
      if (new.id, new.project_id, new.created_by, new.created_at, new.review,
          new.review_status, new.production_url)
         is distinct from
         (old.id, old.project_id, old.created_by, old.created_at, old.review,
          old.review_status, old.production_url) then
        raise exception 'Cột này chỉ máy chủ ghi được' using errcode = '42501';
      end if;
      if not private.is_lead(old.project_id) then
        if (new.title, new.description, new.phase, new.category, new.priority,
            new.due_at, new.assignee_id, new.assignee_label, new.feedback,
            new.acceptance)
           is distinct from
           (old.title, old.description, old.phase, old.category, old.priority,
            old.due_at, old.assignee_id, old.assignee_label, old.feedback,
            old.acceptance) then
          raise exception 'Chỉ Lead dự án sửa được nội dung, hạn và người phụ trách'
            using errcode = '42501';
        end if;
        if new.status is distinct from old.status
           and (new.status not in ('dang_lam', 'cho_duyet', 'bi_chan')
                or old.status = 'xong') then
          raise exception 'Chỉ Lead dự án duyệt hoặc trả sửa được'
            using errcode = '42501';
        end if;
      end if;
    end if;
  end if;

  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not private.is_project_user(new.project_id, new.assignee_id) then
    raise exception 'Người phụ trách chưa ở trong dự án' using errcode = 'P0001';
  end if;

  if new.status = 'bi_chan' then
    if tg_op = 'INSERT' or old.status <> 'bi_chan' then new.blocked_at := now(); end if;
  else
    new.blocked_at := null;
    new.waiting_on := '';
  end if;
  if new.status = 'cho_duyet' and (tg_op = 'INSERT' or old.status <> 'cho_duyet'
     or new.submission_url is distinct from old.submission_url) then
    new.submitted_at := now();
    new.submitted_by := coalesce(auth.uid(), new.submitted_by);
  end if;
  -- Kết quả soát cũ không còn đúng khi bài nộp đổi.
  if tg_op = 'UPDATE' and new.submission_url is distinct from old.submission_url then
    new.review := null;
    new.review_status := '';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger guard_task before insert or update on public.tasks
  for each row execute function private.guard_task();

-- 3. Nhật ký.
create function private.current_batch() returns uuid
language sql volatile set search_path = '' as $$
  select coalesce(nullif(current_setting('app.batch', true), '')::uuid, gen_random_uuid());
$$;

create function private.log_task() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then
    return null;
  end if;
  -- Dự án đang bị xoá thì không ghi (khoá ngoại sẽ lỗi).
  if tg_op = 'DELETE' and not exists (select 1 from public.projects where id = old.project_id) then
    return null;
  end if;
  insert into public.activity (project_id, task_id, actor_id, via_ai, action, before, after, batch_id)
  values (
    coalesce(new.project_id, old.project_id), coalesce(new.id, old.id),
    (select id from public.profiles where id = auth.uid()),
    coalesce(current_setting('app.via_ai', true), '') = '1',
    case tg_op when 'INSERT' then 'tao_viec' when 'UPDATE' then 'sua_viec' else 'xoa_viec' end,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    private.current_batch()
  );
  return null;
end $$;
create trigger log_task after insert or update or delete on public.tasks
  for each row execute function private.log_task();

create function private.log_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.projects where id = old.project_id) then
      -- Không để việc treo ở người đã rời dự án.
      update public.tasks t
      set assignee_id = null,
          assignee_label = coalesce((select full_name from public.profiles where id = old.user_id), '')
      where t.project_id = old.project_id and t.assignee_id = old.user_id and t.status <> 'xong';
      insert into public.activity (project_id, actor_id, action, before, batch_id)
      values (old.project_id, (select id from public.profiles where id = auth.uid()),
              'bo_nguoi', to_jsonb(old), private.current_batch());
    end if;
    return null;
  end if;
  insert into public.activity (project_id, actor_id, via_ai, action, after, batch_id)
  values (new.project_id, (select id from public.profiles where id = auth.uid()),
          coalesce(current_setting('app.via_ai', true), '') = '1',
          'them_nguoi', to_jsonb(new), private.current_batch());
  return null;
end $$;
create trigger log_member after insert or delete on public.project_members
  for each row execute function private.log_member();

-- 4. Bấm thẻ AI đề xuất.
-- Giành thẻ trước (hai người bấm cùng lúc chỉ một người được), sau đó ghi dữ liệu
-- bằng quyền của chính người bấm nên RLS vẫn áp dụng. Lỗi thì huỷ toàn bộ.
create function private.claim_proposal(p_id uuid, p_status text, p_batch uuid)
returns public.proposals
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  select * into v from public.proposals where id = p_id for update;
  if not found or not private.is_member(v.project_id) then
    raise exception 'Không tìm thấy thẻ' using errcode = 'P0001';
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
  if v.status <> 'cho' then
    raise exception 'Thẻ này đã được xử lý' using errcode = 'P0001';
  end if;
  update public.proposals
  set status = p_status, batch_id = p_batch, decided_by = auth.uid(), decided_at = now()
  where id = p_id;
  return v;
end $$;

create function public.dismiss_proposal(p_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.claim_proposal(p_id, 'bo_qua', null);
end $$;

-- Thẻ tạo file trên Drive: chỉ giành thẻ, máy chủ tạo file sau đó.
create function public.claim_production(p_id uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  v := private.claim_proposal(p_id, 'da_lam', null);
  if v.kind <> 'production' then
    raise exception 'Sai loại thẻ' using errcode = 'P0001';
  end if;
  return v.payload || jsonb_build_object('project_id', v.project_id);
end $$;

-- p_payload: nội dung người dùng đã sửa trên thẻ; null thì dùng bản AI soạn.
create function public.apply_proposal(p_id uuid, p_payload jsonb default null) returns uuid
language plpgsql set search_path = '' as $$
declare
  v public.proposals;
  v_batch uuid := gen_random_uuid();
  v_data jsonb;
  c jsonb;
begin
  v := private.claim_proposal(p_id, 'da_lam', v_batch);
  if v.kind = 'production' then
    raise exception 'Thẻ này do máy chủ chạy' using errcode = 'P0001';
  end if;
  v_data := coalesce(p_payload, v.payload);
  perform set_config('app.batch', v_batch::text, true);
  perform set_config('app.via_ai', '1', true);

  if v.kind = 'tao_viec' then
    if jsonb_array_length(coalesce(v_data -> 'tasks', '[]')) = 0 then
      raise exception 'Chưa chọn việc nào' using errcode = 'P0001';
    end if;
    insert into public.tasks (project_id, title, description, phase, category, priority,
      due_at, assignee_id, assignee_label, next_step, acceptance)
    select v.project_id, t ->> 'title', coalesce(t ->> 'description', ''),
      coalesce(t ->> 'phase', ''), coalesce(t ->> 'category', ''),
      coalesce((t ->> 'priority')::smallint, 2), nullif(t ->> 'due_at', '')::timestamptz,
      nullif(t ->> 'assignee_id', '')::uuid, coalesce(t ->> 'assignee_label', ''),
      coalesce(t ->> 'next_step', ''), coalesce(t ->> 'acceptance', '')
    from jsonb_array_elements(v_data -> 'tasks') t;

  elsif v.kind = 'sua_viec' then
    -- Việc cần sửa luôn lấy từ thẻ gốc, không lấy từ bản người dùng gửi lên.
    c := v_data -> 'changes';
    update public.tasks set
      title = coalesce(c ->> 'title', title),
      status = coalesce((c ->> 'status')::public.task_status, status),
      priority = coalesce((c ->> 'priority')::smallint, priority),
      due_at = case when c ? 'due_at' then nullif(c ->> 'due_at', '')::timestamptz else due_at end,
      assignee_id = case when c ? 'assignee_id' then nullif(c ->> 'assignee_id', '')::uuid else assignee_id end,
      assignee_label = case when c ? 'assignee_id' then coalesce(c ->> 'assignee_label', '') else assignee_label end,
      waiting_on = coalesce(c ->> 'waiting_on', waiting_on),
      feedback = coalesce(c ->> 'feedback', feedback),
      next_step = coalesce(c ->> 'next_step', next_step),
      submission_url = coalesce(c ->> 'submission_url', submission_url)
    where id = (v.payload ->> 'task_id')::uuid and project_id = v.project_id;
    if not found then
      raise exception 'Không sửa được việc này' using errcode = '42501';
    end if;

  elsif v.kind = 'them_nguoi' then
    -- AI không bao giờ đề xuất vai trò Lead hay Quản trị.
    insert into public.project_members (project_id, user_id, role)
    values (v.project_id, (v.payload ->> 'user_id')::uuid, 'thanh_vien');
  end if;
  return v_batch;
end $$;

-- 5. Hoàn tác trong 1 phút, chỉ người vừa bấm, chỉ khi chưa ai sửa tiếp.
create function public.undo_batch(p_batch uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.activity; n int := 0;
begin
  if not private.is_active() then
    raise exception 'Không có quyền' using errcode = '42501';
  end if;
  for e in select * from public.activity
    where batch_id = p_batch and actor_id = auth.uid() and undone_at is null
    order by id desc for update
  loop
    if e.created_at < now() - interval '60 seconds' then
      raise exception 'Đã quá 1 phút, không hoàn tác được' using errcode = 'P0001';
    end if;
    if not private.is_member(e.project_id) then
      raise exception 'Không có quyền' using errcode = '42501';
    end if;
    n := n + 1;
    if e.action = 'tao_viec' then
      delete from public.tasks where id = e.task_id
        and updated_at = (e.after ->> 'updated_at')::timestamptz;
      if not found then
        raise exception 'Việc đã được sửa tiếp, không hoàn tác được' using errcode = 'P0001';
      end if;
    elsif e.action = 'sua_viec' then
      update public.tasks t set
        title = o.title, description = o.description, phase = o.phase, category = o.category,
        status = o.status, priority = o.priority, due_at = o.due_at,
        assignee_id = o.assignee_id, assignee_label = o.assignee_label,
        waiting_on = o.waiting_on, submission_url = o.submission_url,
        feedback = o.feedback, next_step = o.next_step, acceptance = o.acceptance
      from jsonb_populate_record(null::public.tasks, e.before) o
      where t.id = e.task_id and t.updated_at = (e.after ->> 'updated_at')::timestamptz;
      if not found then
        raise exception 'Việc đã được sửa tiếp, không hoàn tác được' using errcode = 'P0001';
      end if;
      -- Bản soát và mốc nộp thuộc về bài cũ, trả lại nguyên trạng.
      update public.tasks t set review = o.review, review_status = o.review_status,
        submitted_at = o.submitted_at, submitted_by = o.submitted_by
      from jsonb_populate_record(null::public.tasks, e.before) o where t.id = e.task_id;
    elsif e.action = 'them_nguoi' then
      delete from public.project_members
      where project_id = e.project_id and user_id = (e.after ->> 'user_id')::uuid;
    else
      raise exception 'Thao tác này không hoàn tác được' using errcode = 'P0001';
    end if;
    update public.activity set undone_at = now() where id = e.id;
  end loop;
  if n = 0 then
    raise exception 'Không có gì để hoàn tác' using errcode = 'P0001';
  end if;
  update public.proposals set status = 'hoan_tac' where batch_id = p_batch;
end $$;

-- 6. Lịch chạy giành một khung giờ: trả true nếu được chạy.
--    Chạy lại khi lần trước lỗi (tối đa 3 lần) hoặc treo quá 10 phút.
create function public.claim_slot(p_day date, p_slot text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.schedule_runs (day, slot, status) values (p_day, p_slot, 'dang_chay')
  on conflict (day, slot) do update
    set status = 'dang_chay', attempts = public.schedule_runs.attempts + 1, started_at = now()
    where (public.schedule_runs.status = 'loi' and public.schedule_runs.attempts < 3)
       or (public.schedule_runs.status = 'dang_chay'
           and public.schedule_runs.started_at < now() - interval '10 minutes'
           and public.schedule_runs.attempts < 3);
  return found;
end $$;

revoke execute on all functions in schema private from public;
grant execute on all functions in schema private to authenticated, service_role;
revoke execute on function private.handle_new_user(), private.log_task(), private.log_member()
  from authenticated;
revoke execute on function public.apply_proposal(uuid, jsonb), public.dismiss_proposal(uuid),
  public.claim_production(uuid), public.undo_batch(uuid), public.claim_slot(date, text) from public, anon, authenticated;
grant execute on function public.apply_proposal(uuid, jsonb), public.dismiss_proposal(uuid),
  public.claim_production(uuid), public.undo_batch(uuid) to authenticated;
grant execute on function public.claim_slot(date, text) to service_role;

-- 7. Realtime (chỉ có trên Supabase; bản Postgres thường bỏ qua).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.messages, public.tasks, public.proposals, public.notifications;
  end if;
end $$;
