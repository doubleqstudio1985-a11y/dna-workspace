import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { answer } from "@/lib/chat";
import { projectContext } from "@/lib/data";
import { mentionIds } from "@/lib/people";
import { streamReply } from "@/lib/stream";
import { must, userDb } from "@/lib/supabase";
import type { Message } from "@/lib/types";

export const maxDuration = 300;

const Body = z.object({ projectId: z.guid(), taskId: z.guid().nullish(), text: z.string().trim().min(1).max(8000) });
const fail = (error: string, status: number) => Response.json({ error }, { status });

/** Lưu tin của người dùng rồi để PM AI trả lời, xem lib/stream.ts. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return fail("Phiên đăng nhập đã hết, tải lại trang để đăng nhập.", 401);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Tin nhắn trống hoặc quá dài.", 400);
  const { projectId, taskId, text } = parsed.data;

  const db = await userDb();
  const ctx = await projectContext(db, projectId);
  if (!ctx) return fail("Không tìm thấy dự án.", 404);
  const task = taskId ? ctx.tasks.find((t) => t.id === taskId) ?? null : null;
  if (taskId && !task) return fail("Không tìm thấy việc.", 404);

  let q = db.from("messages").select("*").eq("project_id", projectId).order("created_at", { ascending: false }).limit(12);
  q = taskId ? q.eq("task_id", taskId) : q.is("task_id", null);
  const history = ((await must(q)) as Message[]).reverse();
  const { error } = await db.from("messages").insert({
    project_id: projectId, task_id: taskId ?? null, author_id: me.id, body: text, mentions: mentionIds(text, ctx.people).filter((id) => id !== me.id),
  });
  if (error) return fail("Không gửi được tin, thử lại.", 403);

  return streamReply("chat", (onText) => answer({ me, ctx, text, history, task, onText }));
}
