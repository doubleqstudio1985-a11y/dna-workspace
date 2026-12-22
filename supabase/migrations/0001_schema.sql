-- DNA workspace: bảng dữ liệu.
-- Quyền nằm ở 0002_rls.sql, hàm nghiệp vụ ở 0003_functions.sql.

create schema if not exists private;

create type public.task_status as enum (
  'chua_bat_dau', 'dang_lam', 'cho_duyet', 'can_sua', 'bi_chan', 'xong'
);
create type public.org_role as enum ('quan_tri', 'thanh_vien');
create type public.project_role as enum ('lead', 'thanh_vien');

-- Người dùng đã đăng nhập. Dòng được tạo bởi trigger trên auth.users.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text not null,
  avatar_url text,
  role public.org_role not null default 'thanh_vien',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Danh sách mời: chỉ email có ở đây mới đăng nhập được lần đầu.
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  email text not null unique
    check (email = lower(email) and email like '%_@dna.vn'),
  full_name text not null default '',
  role public.org_role not null default 'thanh_vien',
  invited_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  client text not null default '',
  color text not null default '#6610cf' check (color ~ '^#[0-9a-fA-F]{6}$'),
  drive_folder_id text,
  drive_folder_name text,
  playbook_file_id text,
  playbook_name text,
  playbook_text text,
  playbook_updated_at timestamptz,
  -- Ngưỡng nhắc của AI, xem lib/signals.ts (thiếu khoá nào thì dùng mặc định).
  settings jsonb not null default '{}',
  archived boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.invite_projects (
  invite_id uuid not null references public.invites (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  role public.project_role not null default 'thanh_vien',
  primary key (invite_id, project_id)
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.project_role not null default 'thanh_vien',
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index on public.project_members (user_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 300),
  description text not null default '',
  phase text not null default '',
  category text not null default '',
  status public.task_status not null default 'chua_bat_dau',
  priority smallint not null default 2 check (priority between 1 and 3),
  due_at timestamptz,
  assignee_id uuid references public.profiles (id) on delete set null,
  -- Tên người chưa có tài khoản; tự gắn khi họ đăng nhập lần đầu.
  assignee_label text not null default '',
  waiting_on text not null default '',
  blocked_at timestamptz,
  submission_url text,
  submitted_at timestamptz,
  submitted_by uuid references public.profiles (id) on delete set null,
  -- Kết quả AI soát bài, chỉ máy chủ ghi.
  review jsonb,
  review_status text not null default '',
  feedback text not null default '',
  next_step text not null default '',
  acceptance text not null default '',
  production_url text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint blocked_needs_reason
    check (status <> 'bi_chan' or length(trim(waiting_on)) > 0)
);
create index on public.tasks (project_id, status);
create index on public.tasks (assignee_id, status);

-- Tin nhắn chat dự án (task_id null) và trao đổi trong một việc (task_id có giá trị).
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  kind text not null default 'user' check (kind in ('user', 'ai', 'he_thong')),
  body text not null check (length(body) between 1 and 8000),
  mentions uuid[] not null default '{}',
  -- Widget chỉ đọc; giao diện chỉ vẽ các loại có trong components/widgets.
  widgets jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index on public.messages (project_id, created_at desc);
create index on public.messages (task_id, created_at);

-- Mốc đã đọc. thread_id là id dự án (chat chung) hoặc id việc (trao đổi trong việc).
create table public.reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  thread_id uuid not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, thread_id)
);

-- Thẻ AI đề xuất, chờ người có quyền bấm.
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  kind text not null
    check (kind in ('tao_viec', 'sua_viec', 'them_nguoi', 'production')),
  payload jsonb not null,
  status text not null default 'cho'
    check (status in ('cho', 'da_lam', 'bo_qua', 'hoan_tac')),
  batch_id uuid,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.proposals (project_id, status);

-- Nhật ký: mọi thay đổi việc và thành viên, ghi bằng trigger.
create table public.activity (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects (id) on delete cascade,
  task_id uuid,
  actor_id uuid references public.profiles (id) on delete set null,
  via_ai boolean not null default false,
  action text not null
    check (action in ('tao_viec', 'sua_viec', 'xoa_viec', 'them_nguoi', 'bo_nguoi')),
  before jsonb,
  after jsonb,
  batch_id uuid not null,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.activity (task_id, created_at);
create index on public.activity (batch_id);
create index on public.activity (project_id, created_at desc);

-- Bản tin sáng và check in, mỗi dòng của đúng một người.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('ban_tin', 'check_in')),
  day date not null,
  slot text not null,
  title text not null,
  body text not null default '',
  items jsonb not null default '[]',
  read_at timestamptz,
  useful boolean,
  created_at timestamptz not null default now(),
  unique (user_id, day, slot)
);

-- Chống nhắc trùng: mỗi việc tối đa một lần mỗi ngày cho mỗi người.
create table public.nudges (
  user_id uuid not null references public.profiles (id) on delete cascade,
  subject text not null,
  day date not null,
  signal text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, subject, day)
);

-- Mỗi lần lịch chạy một dòng, kể cả lần im lặng.
create table public.schedule_runs (
  day date not null,
  slot text not null,
  status text not null check (status in ('dang_chay', 'xong', 'loi', 'da_tat')),
  attempts int not null default 1,
  sent int not null default 0,
  detail text not null default '',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (day, slot)
);

create table public.ai_runs (
  id bigint generated always as identity primary key,
  purpose text not null,
  model text not null,
  user_id uuid references public.profiles (id) on delete set null,
  project_id uuid references public.projects (id) on delete set null,
  status text not null check (status in ('ok', 'loi')),
  error text,
  input_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  duration_ms int not null default 0,
  created_at timestamptz not null default now()
);
create index on public.ai_runs (created_at desc);

create table public.app_settings (
  id boolean primary key default true check (id),
  -- Công tắc tắt bản tin và check in mà không tắt app.
  proactive_enabled boolean not null default true,
  brief_at time not null default '08:30',
  checkins_at time[] not null default '{11:00,14:00,17:00}',
  updated_at timestamptz not null default now()
);
insert into public.app_settings default values;

create table public.user_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- Các loại nhắc đã tắt: mã tín hiệu trong lib/signals.ts, hoặc 'ban_tin'.
  muted text[] not null default '{}',
  email_enabled boolean not null default true,
  push_enabled boolean not null default true
);

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  keys jsonb not null,
  created_at timestamptz not null default now()
);

-- Refresh token Google đã mã hoá. Không ai đọc được qua API, chỉ máy chủ.
create table public.google_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  refresh_token_enc text,
  needs_reconnect boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  page text not null default '',
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
