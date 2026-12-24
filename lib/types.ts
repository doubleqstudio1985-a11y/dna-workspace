export type TaskStatus = "chua_bat_dau" | "dang_lam" | "cho_duyet" | "can_sua" | "bi_chan" | "xong";
export const STATUS: Record<TaskStatus, string> = {
  chua_bat_dau: "Chưa bắt đầu", dang_lam: "Đang làm", cho_duyet: "Chờ duyệt",
  can_sua: "Cần sửa", bi_chan: "Bị chặn", xong: "Xong",
};
export const STATUSES = Object.keys(STATUS) as TaskStatus[];
export const PRIORITY: Record<number, string> = { 1: "P1 Gấp", 2: "P2", 3: "P3" };
export const CATEGORIES = ["Content", "Mass com", "Niche com", "KOL", "HCP", "PR", "Fanpage", "Website",
  "Video", "Sản xuất", "Duyệt nội dung", "Triển khai", "Nghiệm thu", "Vận hành", "Kế hoạch"];

export interface Profile {
  id: string; email: string; full_name: string; avatar_url: string | null;
  role: "quan_tri" | "thanh_vien"; active: boolean;
}
export interface Project {
  id: string; name: string; client: string; color: string; archived: boolean;
  drive_folder_id: string | null; drive_folder_name: string | null;
  playbook_file_id: string | null; playbook_name: string | null; playbook_text: string | null;
  playbook_updated_at: string | null; settings: Record<string, number>;
}
export interface Member { project_id: string; user_id: string; role: "lead" | "thanh_vien" }
export interface Review {
  score: number; verdict: string; summary: string;
  issues: { quote: string; rule: string; fix: string }[];
}
export interface Task {
  id: string; project_id: string; title: string; description: string; phase: string; category: string;
  status: TaskStatus; priority: number; due_at: string | null;
  assignee_id: string | null; assignee_label: string; waiting_on: string; blocked_at: string | null;
  submission_url: string | null; submitted_at: string | null; submitted_by: string | null;
  review: Review | null; review_status: string; feedback: string; next_step: string; acceptance: string;
  production_url: string | null; created_at: string; updated_at: string;
}
export type Widget =
  | { type: "bai"; post_ids: string[] }
  | { type: "tien_do" }
  | { type: "hang_cho_duyet" }
  | { type: "viec"; task_ids: string[] }
  | { type: "tin_nhap"; text: string }
  | { type: "goi_y"; options: string[] };
export interface Message {
  id: string; project_id: string; task_id: string | null; author_id: string | null;
  kind: "user" | "ai" | "he_thong"; body: string; mentions: string[]; widgets: Widget[]; created_at: string;
}
export interface DraftTask {
  title: string; description?: string; phase?: string; category?: string; priority?: number;
  due_at?: string | null; assignee_id?: string | null; assignee_label?: string;
  next_step?: string; acceptance?: string;
}
export interface Proposal {
  /** null khi là thẻ tạo dự án; dự án tạo ra mang luôn id của thẻ. */
  id: string; project_id: string | null; message_id: string | null;
  /** Có giá trị khi thẻ nằm trong chat riêng ở trang Hôm nay. */
  owner_id: string | null; assistant_message_id: string | null;
  kind: "tao_viec" | "sua_viec" | "them_nguoi" | "production" | "tao_du_an" | "tao_bai";
  payload: {
    posts?: DraftPost[]; tasks?: DraftTask[]; task_id?: string; user_id?: string; title?: string; name?: string; client?: string;
    changes?: Partial<Pick<Task, "title" | "status" | "priority" | "due_at" | "assignee_id" | "assignee_label"
      | "waiting_on" | "feedback" | "next_step" | "submission_url">>;
  };
  status: "cho" | "da_lam" | "bo_qua" | "hoan_tac"; batch_id: string | null; decided_at: string | null;
}
export interface AssistantMessage { id: string; user_id: string; kind: "user" | "ai"; body: string; widgets: Widget[]; created_at: string }
/** Thẻ sửa việc này có cần quyền Lead không, hay người phụ trách tự bấm được. */
export const changeNeedsLead = (c: NonNullable<Proposal["payload"]["changes"]>, assigneeId: string | null | undefined, meId: string) =>
  !!c.due_at || "assignee_id" in c || !!c.feedback || c.status === "xong" || c.status === "can_sua" || assigneeId !== meId;
export interface NoticeItem {
  signal: string | null; subject: string; project_id: string; task_id?: string; post_id?: string;
  title: string; detail: string; suggest_due?: string; draft?: string;
}
export interface Notice {
  id: string; user_id: string; kind: "ban_tin" | "check_in"; day: string; slot: string;
  title: string; body: string; items: NoticeItem[]; read_at: string | null; useful: boolean | null; created_at: string;
}
export type Result<T = object> = ({ ok: true; undo?: string } & T) | { ok: false; error: string };

/* Bài đăng */
export type PostStatus = "nhap" | "cho_duyet" | "can_sua" | "cho_khach" | "da_duyet" | "da_dang";
export const POST_STATUS: Record<PostStatus, string> = {
  nhap: "Nháp", cho_duyet: "Chờ duyệt", can_sua: "Cần sửa", cho_khach: "Chờ khách duyệt", da_duyet: "Đã duyệt", da_dang: "Đã đăng",
};
export type PostSource = "dna" | "khach" | "doi_tac";
export const POST_SOURCE: Record<PostSource, string> = { dna: "Page DNA", khach: "Page khách", doi_tac: "KOL, đối tác" };
export const CHANNELS = ["Facebook", "Instagram", "TikTok", "YouTube", "Threads", "LinkedIn", "Zalo", "Website", "Báo chí", "Khác"];
export interface Campaign { id: string; project_id: string; name: string; brief: string; start_on: string | null; end_on: string | null }
export interface PostReview {
  verdict: "Đạt brief" | "Cần sửa"; summary: string;
  /** quote là đoạn có thật trong bài, rỗng khi nhận xét về hình hoặc cả bài. */
  checks: { ok: boolean; text: string; quote: string }[];
  feedback: string;
}
export interface Post {
  id: string; project_id: string; campaign_id: string | null; source: PostSource; author_name: string; channel: string;
  title: string; caption: string; link_url: string | null; images: string[]; needs_client: boolean;
  status: PostStatus; publish_at: string | null; hold_reason: string; assignee_id: string | null; feedback: string;
  review: PostReview | null; review_status: string; submitted_at: string | null;
  approved_by: string | null; approved_at: string | null; client_ok_at: string | null; client_note: string;
  posted_at: string | null; posted_url: string | null; created_by: string | null; created_at: string;
  content_at: string; updated_at: string;
}
export type DraftPost = Pick<Post, "source" | "author_name" | "channel" | "title" | "caption" | "needs_client" | "publish_at" | "assignee_id" | "campaign_id">;
/** Lead mới sửa được bài đã duyệt; người soạn sửa được tới lúc đó. */
export const canEditPost = (p: Pick<Post, "status" | "assignee_id" | "created_by">, meId: string, lead: boolean) =>
  p.status !== "da_dang" && (lead || ([p.assignee_id, p.created_by].includes(meId) && ["nhap", "cho_duyet", "can_sua"].includes(p.status)));
