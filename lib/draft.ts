// Biến câu trả lời của AI thành nội dung thẻ nháp. Dùng chung cho chat dự án và chat riêng.
import { z } from "zod";
import { findPerson } from "./people";
import { fromInput } from "./time";
import { CATEGORIES, STATUSES, type DraftTask, type Profile, type Proposal, type Task } from "./types";

export const NewTask = z.object({
  ten: z.string(), nguoi: z.string(), han: z.string(), uu_tien: z.number().int(),
  hang_muc: z.enum(CATEGORIES as [string, ...string[]]), buoc_tiep: z.string(),
});
export const EditTask = z.object({
  ma: z.string(), trang_thai: z.enum(["", ...STATUSES]), han: z.string(), nguoi: z.string(),
  cho_ai: z.string(), feedback: z.string(), link_bai: z.string(),
});

const due = (s: string) => (s.trim() ? fromInput(s.trim()) : null);
/** Tên -> người trong dự án; không khớp thì giữ tên dạng chữ để người dùng chọn. */
const assign = (name: string, people: Profile[]) => {
  if (!name.trim()) return { assignee_id: null, assignee_label: "" };
  const hit = findPerson(name, people);
  return hit ? { assignee_id: hit.id, assignee_label: "" } : { assignee_id: null, assignee_label: name.trim().slice(0, 100) };
};

export const draftTask = (t: z.infer<typeof NewTask>, people: Profile[]): DraftTask => ({
  title: t.ten.trim().slice(0, 300), ...assign(t.nguoi, people), due_at: due(t.han),
  priority: Math.min(3, Math.max(1, t.uu_tien)), category: t.hang_muc, next_step: t.buoc_tiep,
});

export function changesFor(u: z.infer<typeof EditTask>, t: Task, people: Profile[]): NonNullable<Proposal["payload"]["changes"]> {
  const link = /^https:\/\/\S+$/.test(u.link_bai.trim()) ? u.link_bai.trim() : "";
  const at = due(u.han);
  return {
    ...(u.trang_thai && u.trang_thai !== t.status && { status: u.trang_thai as Task["status"] }),
    ...(at && { due_at: at }),
    ...(u.nguoi.trim() && assign(u.nguoi, people)),
    ...(u.trang_thai === "bi_chan" && { waiting_on: u.cho_ai.trim() }),
    ...(u.feedback.trim() && { feedback: u.feedback.trim() }),
    ...(link && { submission_url: link }),
  };
}
