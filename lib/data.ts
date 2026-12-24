import "server-only";
import { must, serviceDb, type Db } from "./supabase";
import type { AssistantMessage, Member, Message, Profile, Project, Task } from "./types";

/** Đọc hết các trang (Supabase trả tối đa 1000 dòng mỗi lần). */
export async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += 1000) {
    const rows = (await must(page(i, i + 999))) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export interface ProjectContext {
  project: Project; members: Member[]; people: Profile[]; leads: string[]; tasks: Task[];
}
/** Dữ liệu một dự án. Truyền client của người dùng thì RLS quyết định họ thấy gì. */
export async function projectContext(db: Db, id: string): Promise<ProjectContext | null> {
  const [project, members, tasks] = await Promise.all([
    db.from("projects").select("*").eq("id", id).maybeSingle().then((r) => r.data as Project | null),
    must(db.from("project_members").select("*").eq("project_id", id)) as Promise<Member[]>,
    readAll<Task>((a, b) => db.from("tasks").select("*").eq("project_id", id)
      .order("due_at", { ascending: true, nullsFirst: false }).order("id").range(a, b)),
  ]);
  if (!project) return null;
  const people = await must(db.from("profiles").select("*").in("id", members.map((m) => m.user_id)).eq("active", true)) as Profile[];
  return { project, members, people, leads: members.filter((m) => m.role === "lead").map((m) => m.user_id), tasks };
}

/** Ghi tin của PM AI. Chỉ gọi sau khi đã kiểm tra quyền của người yêu cầu. */
export async function postAi(m: Pick<Message, "project_id" | "body"> & Partial<Pick<Message, "task_id" | "mentions" | "widgets" | "kind">>): Promise<string> {
  const row = await must(serviceDb().from("messages").insert({ kind: "ai", ...m, body: m.body.slice(0, 8000) || "…" }).select("id").single());
  return (row as { id: string }).id;
}

/** Ghi tin vào chat riêng của một người. user_id luôn phải là người đang đăng nhập. */
export async function postAssistant(m: Pick<AssistantMessage, "user_id" | "kind" | "body"> & Partial<Pick<AssistantMessage, "widgets">>): Promise<string> {
  const row = await must(serviceDb().from("assistant_messages").insert({ ...m, body: m.body.slice(0, 8000) || "…" }).select("id").single());
  return (row as { id: string }).id;
}
