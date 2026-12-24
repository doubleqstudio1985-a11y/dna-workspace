"use server";
// Mọi thao tác ghi dữ liệu dùng client của người dùng, nên RLS là chốt chặn cuối.
// serviceDb() chỉ dùng sau khi thao tác bằng quyền người dùng đã thành công.
import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { currentUser, isAdmin } from "@/lib/auth";
import { postAi } from "@/lib/data";
import { toContent } from "@/lib/extract";
import { fileIdOf, readDrive } from "@/lib/google";
import { mentionIds } from "@/lib/people";
import { friendly, produce, runReview } from "@/lib/review";
import { DEFAULTS, SIGNALS } from "@/lib/signals";
import { must, serviceDb, userDb } from "@/lib/supabase";
import { CATEGORIES, STATUSES, type Profile, type Proposal, type Result, type Task } from "@/lib/types";

const uuid = z.guid();
type Db = Awaited<ReturnType<typeof userDb>>;
/** Lỗi có câu báo hiện thẳng cho người dùng. */
class Say extends Error {}

async function run<T extends object = object>(fn: (db: Db, me: Profile) => Promise<(T & { undo?: string }) | void>): Promise<Result<T>> {
  try {
    const me = await currentUser();
    if (!me) return { ok: false, error: "Phiên đăng nhập đã hết, tải lại trang để đăng nhập." };
    const extra = await fn(await userDb(), me);
    refresh();
    return { ok: true, ...(extra ?? ({} as T)) };
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    if (e instanceof Say) return { ok: false, error: message };
    if (e instanceof z.ZodError) return { ok: false, error: "Dữ liệu nhập chưa hợp lệ, kiểm tra lại." };
    // P0001 và 42501 do hàm của mình ném ra đã là tiếng Việt; lỗi RLS gốc thì không.
    if (code === "P0001" || (code === "42501" && !/row-level|permission denied/.test(message))) return { ok: false, error: message };
    if (code === "42501" || code === "PGRST116") return { ok: false, error: "Bạn không có quyền làm việc này." };
    if (code === "23505") return { ok: false, error: "Mục này đã có rồi." };
    if (code === "23514") return { ok: false, error: "Bị chặn thì cần ghi đang chờ ai." };
    const said = friendly(e);
    if (said.startsWith("Có lỗi")) console.error("[action]", e);
    return { ok: false, error: said };
  }
}

/** Mã để Hoàn tác thay đổi vừa rồi của chính mình trên một việc. */
const lastBatch = async (db: Db, me: Profile, taskId: string) => {
  const { data } = await db.from("activity").select("batch_id").eq("task_id", taskId).eq("actor_id", me.id).order("id", { ascending: false }).limit(1).maybeSingle();
  return data?.batch_id as string | undefined;
};
const say = async (db: Db, me: Profile, project_id: string, task_id: string | null, body: string, mentions: string[] = []) =>
  void await must(db.from("messages").insert({ project_id, task_id, author_id: me.id, body, mentions }).select("id"));
/** Báo “đang soát” ngay để trang biết mà chờ, rồi soát sau khi đã trả lời người dùng. */
const startReview = async (taskId: string, me: Profile) => {
  await must(serviceDb().from("tasks").update({ review_status: "dang_soat" }).eq("id", taskId).select("id"));
  after(() => runReview(taskId, me.id));
};
const patchTask = async (db: Db, id: string, v: object) =>
  (await must(db.from("tasks").update(v).eq("id", id).select("*").single())) as Task;

/* ---------- Việc ---------- */

const TaskFields = z.object({
  title: z.string().trim().min(1).max(300), description: z.string().max(5000), phase: z.string().max(200),
  category: z.enum(["", ...CATEGORIES]), priority: z.number().int().min(1).max(3),
  due_at: z.iso.datetime().nullable(), assignee_id: uuid.nullable(), assignee_label: z.string().max(100),
  next_step: z.string().max(1000), acceptance: z.string().max(2000), waiting_on: z.string().trim().max(200),
  status: z.enum(STATUSES as [Task["status"], ...Task["status"][]]), feedback: z.string().max(4000),
}).partial().strict();

export async function createTask(projectId: string, v: z.input<typeof TaskFields>) {
  return run<{ id: string }>(async (db, me) => {
    const t = await must(db.from("tasks").insert({ ...TaskFields.required({ title: true }).parse(v), project_id: uuid.parse(projectId) }).select("id").single()) as { id: string };
    return { id: t.id, undo: await lastBatch(db, me, t.id) };
  });
}

export async function updateTask(id: string, v: z.input<typeof TaskFields>) {
  return run(async (db, me) => {
    await patchTask(db, uuid.parse(id), TaskFields.parse(v));
    return { undo: await lastBatch(db, me, id) };
  });
}

export async function deleteTask(id: string) {
  return run(async (db) => void await must(db.from("tasks").delete().eq("id", uuid.parse(id)).select("id").single()));
}

export async function submitTask(id: string, url: string) {
  return run(async (db, me) => {
    const link = z.url({ protocol: /^https$/ }).max(2000).safeParse(url.trim());
    if (!link.success) throw new Say("Dán link bài bắt đầu bằng https://");
    const t = await patchTask(db, uuid.parse(id), { submission_url: link.data, status: "cho_duyet" });
    await say(db, me, t.project_id, t.id, `Nộp bài: ${link.data}`);
    await startReview(id, me);
  });
}

export async function reviewAgain(id: string) {
  return run(async (db, me) => {
    // RLS: đọc được việc nghĩa là ở trong dự án.
    const t = await must(db.from("tasks").select("submission_url").eq("id", uuid.parse(id)).single()) as Task;
    if (!t.submission_url) throw new Say("Việc này chưa có bài nộp.");
    await startReview(id, me);
  });
}

export async function approveTask(id: string) {
  return run(async (db, me) => {
    const t = await patchTask(db, uuid.parse(id), { status: "xong" });
    const undo = await lastBatch(db, me, id);
    if (fileIdOf(t.submission_url ?? "") && !t.production_url) {
      const admin = serviceDb();
      const { data: old } = await admin.from("proposals").select("id").eq("kind", "production").eq("status", "cho").eq("payload->>task_id", id);
      if (!old?.length) {
        const message_id = await postAi({ project_id: t.project_id, body: `${me.full_name} đã duyệt “${t.title}”. Mình có thể làm tiếp file production và lưu vào thư mục Drive của dự án.` });
        await must(admin.from("proposals").insert({ project_id: t.project_id, message_id, kind: "production", payload: { task_id: id, title: t.title } }).select("id"));
      }
    }
    return { undo };
  });
}

export async function returnTask(id: string, feedback: string) {
  return run(async (db, me) => {
    const fb = feedback.trim().slice(0, 4000);
    if (!fb) throw new Say("Ghi góp ý để người làm biết cần sửa gì.");
    const t = await patchTask(db, uuid.parse(id), { status: "can_sua", feedback: fb });
    const undo = await lastBatch(db, me, id);
    await say(db, me, t.project_id, t.id, `Trả sửa: ${fb}`, t.assignee_id ? [t.assignee_id] : []);
    return { undo };
  });
}

/** Trả lời câu hỏi “còn làm hay bỏ?” của check in. */
export async function answerStale(id: string, what: "con_lam" | "bo") {
  return run(async (db, me) => {
    const t = await must(db.from("tasks").select("*").eq("id", uuid.parse(id)).single()) as Task;
    if (what === "con_lam") return say(db, me, t.project_id, t.id, "Vẫn đang làm.");
    const { data } = await db.from("project_members").select("user_id").eq("project_id", t.project_id).eq("role", "lead");
    await say(db, me, t.project_id, null, `Đề nghị bỏ việc “${t.title}”. Lead xem giúp.`, (data ?? []).map((x) => x.user_id));
  });
}

/* ---------- Thẻ AI đề xuất ---------- */

const Draft = z.object({
  tasks: z.array(z.object({
    title: z.string().trim().min(1).max(300), description: z.string().optional(), phase: z.string().optional(), category: z.string().optional(),
    priority: z.number().int().min(1).max(3).optional(), due_at: z.iso.datetime().nullish(), assignee_id: uuid.nullish(),
    assignee_label: z.string().max(100).optional(), next_step: z.string().optional(), acceptance: z.string().optional(),
  })).min(1).max(60),
});

const NewProjectCard = z.object({ name: z.string().trim().min(1).max(200), client: z.string().trim().max(200).default("") });

export async function applyProposal(id: string, edited?: z.input<typeof Draft> | z.input<typeof NewProjectCard>) {
  return run(async (db, me) => {
    const p = await must(db.from("proposals").select("*").eq("id", uuid.parse(id)).single()) as Proposal;
    if (p.kind === "production") {
      const v = await must(db.rpc("claim_production", { p_id: id })) as { task_id: string; title: string; project_id: string };
      try {
        const url = await produce(v.task_id, me.id);
        await postAi({ project_id: v.project_id, body: `Đã lưu file production “${v.title}” vào thư mục dự án (${me.full_name} bấm): ${url}` });
      } catch (e) {
        await serviceDb().from("proposals").update({ status: "cho", decided_by: null, decided_at: null }).eq("id", id);
        throw e;
      }
      return;
    }
    if (p.kind === "tao_du_an") {
      const v = NewProjectCard.parse(edited ?? p.payload);
      return void await must(db.rpc("apply_project", { p_id: id, p_name: v.name, p_client: v.client }));
    }
    const undo = await must(db.rpc("apply_proposal", { p_id: id, p_payload: p.kind === "tao_viec" && edited ? Draft.parse(edited) : null })) as string;
    // Bài nộp được soát ngay nên việc sẽ đổi tiếp, không hoàn tác được nữa.
    if (p.payload.changes?.submission_url) return void await startReview(p.payload.task_id!, me);
    return { undo };
  });
}

export async function dismissProposal(id: string) {
  return run(async (db) => { const { error } = await db.rpc("dismiss_proposal", { p_id: uuid.parse(id) }); if (error) throw error; });
}
export async function undo(batch: string) {
  return run(async (db) => { const { error } = await db.rpc("undo_batch", { p_batch: uuid.parse(batch) }); if (error) throw error; });
}

/* ---------- Đã đọc, bản tin ---------- */

export async function markRead(projectId: string, threadId: string) {
  const me = await currentUser();
  if (!me) return;
  await (await userDb()).from("reads").upsert({ user_id: me.id, project_id: projectId, thread_id: threadId, last_read_at: new Date().toISOString() });
}
export async function rateNotice(id: string, useful: boolean) {
  return run(async (db) => void await must(db.from("notifications").update({ useful }).eq("id", uuid.parse(id)).select("id").single()));
}
export async function readNotice(id: string) {
  if (await currentUser()) await (await userDb()).from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).is("read_at", null);
}

/* ---------- Dự án ---------- */

const ProjectFields = z.object({
  name: z.string().trim().min(1).max(200), client: z.string().trim().max(200), color: z.string().regex(/^#[0-9a-f]{6}$/i),
  archived: z.boolean(), playbook_text: z.string().max(200_000).nullable(),
  drive_folder_id: z.string().max(200).nullable(), drive_folder_name: z.string().max(300).nullable(),
  settings: z.object(Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, z.number().min(0.5).max(1000)]))).partial().strict(),
}).partial().strict();

export async function createProject(v: { name: string; client: string; color: string }) {
  return run<{ id: string }>(async (db, me) => {
    if (!isAdmin(me)) throw new Say("Chỉ Quản trị tạo được dự án.");
    const id = randomUUID();
    await must(db.from("projects").insert({ id, created_by: me.id, ...ProjectFields.required({ name: true }).parse(v) }).select("id"));
    await must(db.from("project_members").insert({ project_id: id, user_id: me.id, role: "lead" }).select("user_id"));
    return { id };
  });
}

export async function updateProject(id: string, v: z.input<typeof ProjectFields>) {
  return run(async (db) => {
    const f = ProjectFields.parse(v);
    await must(db.from("projects").update({
      ...f, ...("playbook_text" in f && { playbook_file_id: null, playbook_name: null, playbook_updated_at: new Date().toISOString() }),
    }).eq("id", uuid.parse(id)).select("id").single());
  });
}

/** Đọc playbook từ Drive bằng quyền của lead và lưu bản chữ, để cả nhóm soát được. */
export async function loadPlaybook(projectId: string, fileId: string) {
  return run(async (db, me) => {
    const file = await readDrive(me.id, z.string().regex(/^[\w-]{10,}$/).parse(fileId));
    const doc = await toContent(file);
    if (doc.type !== "document" || doc.source.type !== "text") throw new Say("Playbook cần là Google Docs, Word hoặc file chữ (chưa nhận PDF).");
    await must(db.from("projects").update({
      playbook_file_id: fileId, playbook_name: file.name, playbook_text: doc.source.data.slice(0, 200_000), playbook_updated_at: new Date().toISOString(),
    }).eq("id", uuid.parse(projectId)).select("id").single());
  });
}

export async function setMember(projectId: string, userId: string, role: "lead" | "thanh_vien" | null) {
  return run(async (db) => {
    const key = { project_id: uuid.parse(projectId), user_id: uuid.parse(userId) };
    if (role === null) return void await must(db.from("project_members").delete().match(key).select("user_id").single());
    const { data } = await db.from("project_members").select("role").match(key).maybeSingle();
    if (data) await must(db.from("project_members").update({ role }).match(key).select("user_id").single());
    else await must(db.from("project_members").insert({ ...key, role }).select("user_id"));
  });
}

/* ---------- Nhóm (Quản trị) ---------- */

export async function invite(v: { email: string; full_name: string; role: "quan_tri" | "thanh_vien"; projects: { id: string; role: "lead" | "thanh_vien" }[] }) {
  return run(async (db, me) => {
    if (!isAdmin(me)) throw new Say("Chỉ Quản trị mời được thành viên.");
    const email = v.email.trim().toLowerCase();
    if (!/^[^\s@]+@dna\.vn$/.test(email)) throw new Say("Chỉ mời được email @dna.vn.");
    const { data: had } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
    if (had) throw new Say("Người này đã có tài khoản. Thêm vào dự án trong Cài đặt dự án.");
    const row = await must(db.from("invites").upsert({
      email, full_name: z.string().trim().max(100).parse(v.full_name), role: z.enum(["quan_tri", "thanh_vien"]).parse(v.role), invited_by: me.id,
    }, { onConflict: "email" }).select("id").single()) as { id: string };
    const { error } = await db.from("invite_projects").delete().eq("invite_id", row.id);
    if (error) throw error;
    if (v.projects.length) {
      await must(db.from("invite_projects").insert(v.projects.map((p) => ({ invite_id: row.id, project_id: uuid.parse(p.id), role: p.role }))).select("invite_id"));
    }
  });
}
export async function removeInvite(id: string) {
  return run(async (db) => void await must(db.from("invites").delete().eq("id", uuid.parse(id)).is("accepted_at", null).select("id").single()));
}
export async function setProfile(id: string, v: { role?: "quan_tri" | "thanh_vien"; active?: boolean; full_name?: string }) {
  return run(async (db) => {
    const f = z.object({ role: z.enum(["quan_tri", "thanh_vien"]), active: z.boolean(), full_name: z.string().trim().min(1).max(100) }).partial().strict().parse(v);
    await must(db.from("profiles").update(f).eq("id", uuid.parse(id)).select("id").single());
  });
}

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export async function saveAppSettings(v: { proactive_enabled?: boolean; brief_at?: string; checkins_at?: string[] }) {
  return run(async (db) => {
    const f = z.object({ proactive_enabled: z.boolean(), brief_at: HHMM, checkins_at: z.array(HHMM).max(8) }).partial().strict().parse(v);
    await must(db.from("app_settings").update({ ...f, updated_at: new Date().toISOString() }).eq("id", true).select("id").single());
  });
}

/* ---------- Cá nhân ---------- */

export async function saveMySettings(v: { muted: string[]; email_enabled: boolean; push_enabled: boolean }) {
  return run(async (db, me) => {
    const muted = v.muted.filter((m) => m === "ban_tin" || m in SIGNALS);
    await must(db.from("user_settings").upsert({ user_id: me.id, muted, email_enabled: !!v.email_enabled, push_enabled: !!v.push_enabled }).select("user_id"));
  });
}

export async function savePush(sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  return run(async (_db, me) => {
    const s = z.object({ endpoint: z.url({ protocol: /^https$/ }).max(1000), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).parse(sub);
    // Máy chủ sẽ gọi tới endpoint này nên chỉ nhận dịch vụ push của các trình duyệt.
    const host = new URL(s.endpoint).hostname;
    if (!/(^|\.)(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(host)) throw new Say("Trình duyệt này chưa được hỗ trợ.");
    // Máy dùng chung: đăng ký chuyển sang người đăng nhập gần nhất.
    await must(serviceDb().from("push_subscriptions").upsert({ ...s, user_id: me.id }).select("endpoint"));
  });
}
export async function removePush(endpoint: string) {
  return run(async (db) => { const { error } = await db.from("push_subscriptions").delete().eq("endpoint", endpoint); if (error) throw error; });
}

export async function sendFeedback(page: string, body: string) {
  return run(async (db, me) => {
    const text = body.trim().slice(0, 4000);
    if (!text) throw new Say("Viết vài chữ trước khi gửi.");
    const { error } = await db.from("feedback").insert({ user_id: me.id, page: page.slice(0, 300), body: text });
    if (error) throw error;
  });
}

/** Trao đổi trong một việc mà không gọi AI. */
export async function commentTask(taskId: string, text: string) {
  return run(async (db, me) => {
    const t = await must(db.from("tasks").select("project_id").eq("id", uuid.parse(taskId)).single()) as Task;
    const people = await must(db.from("profiles").select("id, full_name").eq("active", true)) as Profile[];
    await say(db, me, t.project_id, taskId, text.trim().slice(0, 8000), mentionIds(text, people));
  });
}
