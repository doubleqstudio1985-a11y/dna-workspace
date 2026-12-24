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
  kind: "tao_viec" | "sua_viec" | "them_nguoi" | "production" | "tao_du_an";
  payload: {
    tasks?: DraftTask[]; task_id?: string; user_id?: string; title?: string; name?: string; client?: string;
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
  signal: string | null; subject: string; project_id: string; task_id?: string;
  title: string; detail: string; suggest_due?: string; draft?: string;
}
export interface Notice {
  id: string; user_id: string; kind: "ban_tin" | "check_in"; day: string; slot: string;
  title: string; body: string; items: NoticeItem[]; read_at: string | null; useful: boolean | null; created_at: string;
}
export type Result<T = object> = ({ ok: true; undo?: string } & T) | { ok: false; error: string };
