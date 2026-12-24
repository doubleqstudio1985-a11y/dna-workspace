import { z } from "zod";
import { assist, homeContext } from "@/lib/assistant";
import { currentUser } from "@/lib/auth";
import { postAssistant } from "@/lib/data";
import { streamReply } from "@/lib/stream";
import { must, userDb } from "@/lib/supabase";
import type { AssistantMessage } from "@/lib/types";

export const maxDuration = 300;

const Body = z.object({ text: z.string().trim().min(1).max(8000) });

/** Chat riêng với AI ở trang Hôm nay. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Phiên đăng nhập đã hết, tải lại trang để đăng nhập." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Tin nhắn trống hoặc quá dài." }, { status: 400 });
  const { text } = parsed.data;
  try {
    const db = await userDb();
    const [ctx, rows] = await Promise.all([
      homeContext(db, me),
      must(db.from("assistant_messages").select("*").order("created_at", { ascending: false }).limit(14)) as Promise<AssistantMessage[]>,
    ]);
    await postAssistant({ user_id: me.id, kind: "user", body: text });
    return streamReply("tro-ly", (onText) => assist({ me, ctx, text, history: rows.reverse(), onText }));
  } catch (e) {
    console.error("[tro-ly]", e);
    return Response.json({ error: "Không gửi được tin, thử lại." }, { status: 500 });
  }
}
