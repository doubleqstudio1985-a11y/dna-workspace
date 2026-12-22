import { currentUser } from "@/lib/auth";
import { readAll } from "@/lib/data";
import { must, userDb } from "@/lib/supabase";
import { vn } from "@/lib/time";
import { PRIORITY, STATUS, type Profile, type Project, type Task } from "@/lib/types";

// Ô bắt đầu bằng = + - @ bị Excel hiểu là công thức nên thêm dấu nháy.
const cell = (v: unknown) => {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
};
const when = (d: string | null) => (d ? `${vn(d).day} ${vn(d).hhmm}` : "");

/** Xuất mọi việc người dùng được xem ra CSV mở được bằng Excel và Google Sheets. */
export async function GET() {
  if (!(await currentUser())) return Response.json({ error: "Chưa đăng nhập" }, { status: 401 });
  const db = await userDb();
  const [tasks, projects, people] = await Promise.all([
    readAll<Task>((a, b) => db.from("tasks").select("*").order("project_id").order("due_at").order("id").range(a, b)),
    must(db.from("projects").select("id, name")) as Promise<Project[]>,
    must(db.from("profiles").select("id, full_name")) as Promise<Profile[]>,
  ]);
  const pn = new Map(projects.map((p) => [p.id, p.name])), un = new Map(people.map((p) => [p.id, p.full_name]));
  const rows = [
    ["Dự án", "Phase", "Việc", "Hạng mục", "Phụ trách", "Trạng thái", "Chờ ai", "Ưu tiên", "Hạn", "Link bài", "Điểm soát", "Góp ý", "Bước tiếp", "File production", "Tạo lúc", "Cập nhật"],
    ...tasks.map((t) => [pn.get(t.project_id), t.phase, t.title, t.category, un.get(t.assignee_id ?? "") ?? t.assignee_label, STATUS[t.status],
      t.waiting_on, PRIORITY[t.priority], when(t.due_at), t.submission_url, t.review?.score, t.feedback, t.next_step, t.production_url, when(t.created_at), when(t.updated_at)]),
  ];
  return new Response("\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="dna-viec-${vn(new Date()).day}.csv"`, "Cache-Control": "no-store" },
  });
}
