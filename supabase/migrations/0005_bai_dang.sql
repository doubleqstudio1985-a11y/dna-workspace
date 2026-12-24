-- Campaign, bài đăng, duyệt bài và lịch đăng.

create type public.post_status as enum (
  'nhap', 'cho_duyet', 'can_sua', 'cho_khach', 'da_duyet', 'da_dang'
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  -- AI soát bài theo brief này, cộng với playbook của dự án.
  brief text not null default '' check (length(brief) <= 20000),
  start_on date,
  end_on date,
  created_at timestamptz not null default now(),
  check (end_on is null or start_on is null or end_on >= start_on),
  unique (id, project_id)
);
create index on public.campaigns (project_id);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  campaign_id uuid,
  source text not null check (source in ('dna', 'khach', 'doi_tac')),
  -- Tên page, KOL hoặc đối tác đăng bài.
  author_name text not null check (length(trim(author_name)) between 1 and 200),
  channel text not null check (length(channel) between 1 and 40),
  title text not null check (length(trim(title)) between 1 and 300),
  caption text not null default '' check (length(caption) <= 20000),
  link_url text check (link_url ~ '^https://' and length(link_url) <= 2000),
  -- Đường dẫn trong kho ảnh, luôn nằm dưới <dự án>/<bài>/.
  images text[] not null default '{}',
  needs_client boolean not null default false,
  status public.post_status not null default 'nhap',
  publish_at timestamptz,
  -- Có chữ nghĩa là đang tạm dừng, dù bài đã duyệt.
  hold_reason text not null default '' check (length(hold_reason) <= 500),
  assignee_id uuid references public.profiles (id) on delete set null,
  feedback text not null default '' check (length(feedback) <= 4000),
  -- Kết quả AI soát, chỉ máy chủ ghi.
  review jsonb,
  review_status text not null default '',
  submitted_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  client_ok_at timestamptz,
  client_note text not null default '' check (length(client_note) <= 1000),
  posted_at timestamptz,
  posted_url text check (posted_url ~ '^https://' and length(posted_url) <= 2000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Đổi mỗi khi nội dung đăng thay đổi.
  content_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  -- Campaign phải thuộc đúng dự án của bài.
  foreign key (campaign_id, project_id) references public.campaigns (id, project_id)
    on delete set null (campaign_id)
);
create index on public.posts (project_id, status);
create index on public.posts (publish_at);
create index on public.posts (assignee_id, status);
create index on public.posts (campaign_id);

alter table public.activity
  add column post_id uuid,
  drop constraint activity_action_check,
  add constraint activity_action_check check (action in (
    'tao_viec', 'sua_viec', 'xoa_viec', 'them_nguoi', 'bo_nguoi', 'tao_bai', 'sua_bai', 'xoa_bai'));
create index on public.activity (post_id, created_at) where post_id is not null;

alter table public.proposals
  drop constraint proposals_kind_check,
  add constraint proposals_kind_check
    check (kind in ('tao_viec', 'sua_viec', 'them_nguoi', 'production', 'tao_du_an', 'tao_bai'));

/* Quyền */

revoke all on public.campaigns, public.posts from anon, authenticated;
grant all on public.campaigns, public.posts to service_role;
grant select, insert, delete on public.campaigns to authenticated;
grant update (name, brief, start_on, end_on) on public.campaigns to authenticated;
grant select, insert, update, delete on public.posts to authenticated;
alter table public.campaigns enable row level security;
alter table public.posts enable row level security;

create policy "doc_campaigns" on public.campaigns for select to authenticated
  using (private.is_member(project_id));
create policy "tao_campaigns" on public.campaigns for insert to authenticated
  with check (private.is_lead(project_id));
create policy "sua_campaigns" on public.campaigns for update to authenticated
  using (private.is_lead(project_id)) with check (private.is_lead(project_id));
create policy "xoa_campaigns" on public.campaigns for delete to authenticated
  using (private.is_lead(project_id));

-- Ai trong dự án cũng soạn được bài; chỉ Lead duyệt. Chi tiết ở trigger guard_post.
create policy "doc_posts" on public.posts for select to authenticated
  using (private.is_member(project_id));
create policy "tao_posts" on public.posts for insert to authenticated
  with check (private.is_member(project_id));
create policy "sua_posts" on public.posts for update to authenticated
  using (private.is_lead(project_id) or (private.is_member(project_id)
    and (select auth.uid()) in (assignee_id, created_by)))
  with check (private.is_member(project_id));
create policy "xoa_posts" on public.posts for delete to authenticated
  using (private.is_lead(project_id) or (private.is_member(project_id)
    and created_by = (select auth.uid()) and status = 'nhap'));

/* Quy trình: nháp -> chờ duyệt -> (chờ khách) -> đã duyệt -> đã đăng */

create function private.guard_post() returns trigger
language plpgsql set search_path = '' as $$
declare v_lead boolean; v_content boolean := false; v_img text;
begin
  if current_user = 'authenticated' then
    v_lead := private.is_lead(new.project_id);
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
      new.created_at := now();
      new.status := 'nhap';
      new.images := '{}';
      new.hold_reason := ''; new.feedback := ''; new.client_note := '';
      new.review := null; new.review_status := '';
      new.submitted_at := null; new.approved_by := null; new.approved_at := null;
      new.client_ok_at := null; new.posted_at := null; new.posted_url := null;
      if not v_lead then
        if new.assignee_id is not null and new.assignee_id <> auth.uid() then
          raise exception 'Chỉ Lead dự án giao bài cho người khác' using errcode = '42501';
        end if;
        new.assignee_id := auth.uid();
      end if;
    else
      if (new.id, new.project_id, new.created_by, new.created_at, new.review, new.review_status,
          new.submitted_at, new.approved_by, new.approved_at, new.client_ok_at, new.posted_at)
         is distinct from
         (old.id, old.project_id, old.created_by, old.created_at, old.review, old.review_status,
          old.submitted_at, old.approved_by, old.approved_at, old.client_ok_at, old.posted_at) then
        raise exception 'Cột này chỉ máy chủ ghi được' using errcode = '42501';
      end if;
      v_content := (new.source, new.author_name, new.channel, new.caption, new.link_url, new.images)
        is distinct from (old.source, old.author_name, old.channel, old.caption, old.link_url, old.images);

      if not v_lead then
        if (new.assignee_id, new.feedback, new.hold_reason, new.client_note)
           is distinct from (old.assignee_id, old.feedback, old.hold_reason, old.client_note) then
          raise exception 'Chỉ Lead dự án giao bài, góp ý hoặc tạm dừng' using errcode = '42501';
        end if;
        if old.status in ('cho_khach', 'da_duyet', 'da_dang') and (v_content
           or (new.title, new.publish_at, new.campaign_id, new.needs_client)
              is distinct from (old.title, old.publish_at, old.campaign_id, old.needs_client)) then
          raise exception 'Bài đã duyệt, nhờ Lead mở lại để sửa' using errcode = '42501';
        end if;
      end if;
      if v_content and old.status = 'da_dang' then
        raise exception 'Bài đã đăng, không sửa nội dung được nữa' using errcode = 'P0001';
      end if;

      if new.status is distinct from old.status then
        if new.status = 'cho_duyet' and old.status in ('nhap', 'can_sua') then
          if trim(new.caption) = '' and new.link_url is null and new.images = '{}' then
            raise exception 'Bài chưa có nội dung, hình hoặc link' using errcode = 'P0001';
          end if;
        elsif new.status = 'nhap' and old.status = 'cho_duyet' then
          null; -- rút về sửa tiếp
        elsif new.status = 'da_dang' and old.status = 'da_duyet' then
          if new.hold_reason <> '' then
            raise exception 'Bài đang tạm dừng' using errcode = 'P0001';
          end if;
        elsif not v_lead then
          raise exception 'Chỉ Lead dự án duyệt hoặc trả sửa được' using errcode = '42501';
        elsif new.status = 'cho_khach' and old.status = 'cho_duyet' and new.needs_client then
          null;
        elsif new.status = 'da_duyet' and (old.status in ('cho_khach', 'da_dang')
              or (old.status = 'cho_duyet' and not new.needs_client)) then
          null;
        elsif new.status = 'can_sua' and old.status in ('cho_duyet', 'cho_khach', 'da_duyet') then
          if trim(new.feedback) = '' then
            raise exception 'Ghi góp ý để người làm biết cần sửa gì' using errcode = 'P0001';
          end if;
        elsif new.status = 'cho_duyet' and old.status in ('cho_khach', 'da_duyet') then
          null; -- mở lại
        else
          raise exception 'Không chuyển bài sang trạng thái này được' using errcode = 'P0001';
        end if;
        -- Duyệt là duyệt đúng bản đang có, không sửa kèm trong cùng một lần.
        if v_content and new.status in ('cho_khach', 'da_duyet', 'da_dang') then
          raise exception 'Lưu nội dung trước rồi mới duyệt' using errcode = 'P0001';
        end if;
      elsif old.status in ('cho_khach', 'da_duyet') and v_content then
        -- Lead sửa bài đã duyệt thì bài phải được duyệt lại.
        new.status := 'cho_duyet';
      elsif old.status = 'da_duyet' and old.client_ok_at is null and new.needs_client then
        new.status := 'cho_khach';
      elsif old.status = 'cho_khach' and not new.needs_client then
        new.status := 'da_duyet';
      end if;

      if new.status is distinct from old.status then
        if new.status in ('nhap', 'cho_duyet', 'can_sua') then
          new.approved_by := null; new.approved_at := null;
          new.client_ok_at := null; new.client_note := '';
        end if;
        if new.status = 'cho_duyet' then new.submitted_at := now(); end if;
        if old.status = 'cho_duyet' and new.status in ('cho_khach', 'da_duyet') then
          new.approved_by := auth.uid(); new.approved_at := now(); new.feedback := '';
        end if;
        if old.status = 'cho_khach' and new.status = 'da_duyet' and new.needs_client then
          new.client_ok_at := now();
        end if;
        if new.status = 'da_dang' then new.posted_at := now(); end if;
        if old.status = 'da_dang' then new.posted_at := null; new.posted_url := null; end if;
      end if;
    end if;

    foreach v_img in array new.images loop
      if v_img !~ ('^' || new.project_id || '/' || new.id || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
        raise exception 'Đường dẫn ảnh không hợp lệ' using errcode = 'P0001';
      end if;
    end loop;
    if cardinality(new.images) > 10 then
      raise exception 'Mỗi bài tối đa 10 ảnh' using errcode = 'P0001';
    end if;
  end if;

  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not private.is_project_user(new.project_id, new.assignee_id) then
    raise exception 'Người phụ trách chưa ở trong dự án' using errcode = 'P0001';
  end if;
  if v_content then
    new.content_at := clock_timestamp();
    new.review := null;
    new.review_status := '';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger guard_post before insert or update on public.posts
  for each row execute function private.guard_post();

create function private.log_post() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'updated_at' = to_jsonb(old) - 'updated_at' then
    return null;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from public.projects where id = old.project_id) then
    return null;
  end if;
  insert into public.activity (project_id, post_id, actor_id, via_ai, action, before, after, batch_id)
  values (
    coalesce(new.project_id, old.project_id), coalesce(new.id, old.id),
    (select id from public.profiles where id = auth.uid()),
    coalesce(current_setting('app.via_ai', true), '') = '1',
    case tg_op when 'INSERT' then 'tao_bai' when 'UPDATE' then 'sua_bai' else 'xoa_bai' end,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    private.current_batch()
  );
  return null;
end $$;
create trigger log_post after insert or update or delete on public.posts
  for each row execute function private.log_post();

-- Bấm thẻ bài AI soạn. p_posts là bản người dùng đã sửa; null thì dùng bản gốc.
create function public.apply_posts(p_id uuid, p_posts jsonb default null) returns uuid
language plpgsql set search_path = '' as $$
declare v public.proposals; v_batch uuid := gen_random_uuid(); v_data jsonb;
begin
  v := private.claim_proposal(p_id, 'da_lam', v_batch);
  if v.kind <> 'tao_bai' then
    raise exception 'Sai loại thẻ' using errcode = 'P0001';
  end if;
  v_data := coalesce(p_posts, v.payload -> 'posts');
  if jsonb_array_length(coalesce(v_data, '[]')) = 0 then
    raise exception 'Chưa chọn bài nào' using errcode = 'P0001';
  end if;
  perform set_config('app.batch', v_batch::text, true);
  perform set_config('app.via_ai', '1', true);
  insert into public.posts (project_id, campaign_id, source, author_name, channel, title, caption,
    needs_client, publish_at, assignee_id)
  select v.project_id, nullif(t ->> 'campaign_id', '')::uuid, t ->> 'source', t ->> 'author_name',
    t ->> 'channel', t ->> 'title', coalesce(t ->> 'caption', ''),
    coalesce((t ->> 'needs_client')::boolean, false), nullif(t ->> 'publish_at', '')::timestamptz,
    nullif(t ->> 'assignee_id', '')::uuid
  from jsonb_array_elements(v_data) t;
  return v_batch;
end $$;
revoke execute on function public.apply_posts(uuid, jsonb) from public, anon;
grant execute on function public.apply_posts(uuid, jsonb) to authenticated;
revoke execute on function private.guard_post(), private.log_post() from public;
grant execute on function private.guard_post() to authenticated, service_role;

/* Hai hàm cũ, thêm phần cho bài đăng */

create or replace function public.undo_batch(p_batch uuid) returns void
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
    elsif e.action = 'tao_bai' then
      delete from public.posts where id = e.post_id
        and updated_at = (e.after ->> 'updated_at')::timestamptz;
      if not found then
        raise exception 'Bài đã được sửa tiếp, không hoàn tác được' using errcode = 'P0001';
      end if;
    elsif e.action = 'sua_bai' then
      -- content_at vẫn mới, để kết quả soát đang chạy dở cho bản vừa bỏ không ghi đè.
      update public.posts t set
        campaign_id = (select id from public.campaigns where id = o.campaign_id),
        source = o.source, author_name = o.author_name, channel = o.channel, title = o.title,
        caption = o.caption, link_url = o.link_url, images = o.images, needs_client = o.needs_client,
        status = o.status, publish_at = o.publish_at, hold_reason = o.hold_reason, assignee_id = o.assignee_id,
        feedback = o.feedback, review = o.review, review_status = o.review_status,
        submitted_at = o.submitted_at, approved_by = o.approved_by, approved_at = o.approved_at,
        client_ok_at = o.client_ok_at, client_note = o.client_note,
        posted_at = o.posted_at, posted_url = o.posted_url
      from jsonb_populate_record(null::public.posts, e.before) o
      where t.id = e.post_id and t.updated_at = (e.after ->> 'updated_at')::timestamptz;
      if not found then
        raise exception 'Bài đã được sửa tiếp, không hoàn tác được' using errcode = 'P0001';
      end if;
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

create or replace function private.log_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.projects where id = old.project_id) then
      -- Không để việc treo ở người đã rời dự án.
      update public.tasks t
      set assignee_id = null,
          assignee_label = coalesce((select full_name from public.profiles where id = old.user_id), '')
      where t.project_id = old.project_id and t.assignee_id = old.user_id and t.status <> 'xong';
      update public.posts set assignee_id = null
      where project_id = old.project_id and assignee_id = old.user_id and status <> 'da_dang';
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

/* Kho ảnh kín: chỉ máy chủ đọc và ghi, sau khi đã kiểm tra quyền xem bài. */
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('bai-dang', 'bai-dang', false, 4194304, '{image/jpeg,image/png,image/webp}')
    on conflict (id) do nothing;
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.posts, public.campaigns;
  end if;
end $$;
