import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { mimeOf, readImage } from "@/lib/posts";
import { userDb } from "@/lib/supabase";

/** Ảnh của bài: ai xem được bài (theo RLS) thì xem được ảnh. */
export async function GET(_req: Request, { params }: { params: Promise<{ duong: string[] }> }) {
  const { duong } = await params, path = duong.join("/");
  const none = () => new Response("Không tìm thấy ảnh", { status: 404 });
  if (!(await currentUser()) || duong.length !== 3 || !z.guid().safeParse(duong[1]).success) return none();
  const { data } = await (await userDb()).from("posts").select("images").eq("id", duong[1]).maybeSingle();
  if (!(data?.images as string[] | undefined)?.includes(path)) return none();
  try {
    return new Response(new Uint8Array(await readImage(path)), { headers: { "Content-Type": mimeOf(path), "Cache-Control": "private, max-age=86400, immutable" } });
  } catch (e) { console.error("[anh]", e); return none(); }
}
