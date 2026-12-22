import { createHash, timingSafeEqual } from "node:crypto";
import { tick } from "@/lib/proactive";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const hash = (s: string) => createHash("sha256").update(s).digest();

/** Lịch gọi mỗi 15 phút, kèm header Authorization: Bearer CRON_SECRET. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqual(hash(req.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return Response.json({ error: "Không có quyền" }, { status: 401 });
  }
  const r = await tick();
  return Response.json(r, { status: r.status === "loi" ? 500 : 200 });
}
