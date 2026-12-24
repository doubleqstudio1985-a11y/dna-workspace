import { randomUUID } from "node:crypto";
import { z } from "zod";
import { currentUser, isLead } from "@/lib/auth";
import { BUCKET, imageExt, mimeOf } from "@/lib/posts";
import { must, serviceDb, userDb } from "@/lib/supabase";
import { canEditPost, type Member, type Post } from "@/lib/types";

const no = (error: string, status = 400) => Response.json({ error }, { status });

/** Thêm một ảnh vào bài. Trình duyệt đã thu nhỏ ảnh trước khi gửi. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return no("Phiên đăng nhập đã hết, tải lại trang để đăng nhập.", 401);
  // Cookie tự gửi kèm nên chặn form của trang khác.
  if (req.headers.get("sec-fetch-site") === "cross-site") return no("Yêu cầu không hợp lệ.", 403);
  const { id } = await params;
  if (!z.guid().safeParse(id).success) return no("Không tìm thấy bài.", 404);
  const db = await userDb();
  const post = await must(db.from("posts").select("*").eq("id", id).maybeSingle()) as Post | null;
  if (!post) return no("Không tìm thấy bài.", 404);
  const members = await must(db.from("project_members").select("*").eq("project_id", post.project_id)) as Member[];
  if (!canEditPost(post, me.id, isLead(me, members, post.project_id))) return no("Bạn không sửa được bài này lúc này.", 403);
  if (post.images.length >= 10) return no("Mỗi bài tối đa 10 ảnh.");
  const file = (await req.formData().catch(() => null))?.get("anh");
  if (!(file instanceof File) || !file.size) return no("Chưa chọn ảnh.");
  if (file.size > 4 * 1024 * 1024) return no("Ảnh lớn hơn 4 MB.");
  const bytes = Buffer.from(await file.arrayBuffer()), ext = imageExt(bytes);
  if (!ext) return no("Chỉ nhận ảnh JPG, PNG hoặc WebP. Video thì dán link.");

  const path = `${post.project_id}/${id}/${randomUUID()}.${ext}`, box = serviceDb().storage.from(BUCKET);
  const { error } = await box.upload(path, bytes, { contentType: mimeOf(path) });
  if (error) { console.error("[anh]", error); return no("Chưa lưu được ảnh, thử lại.", 502); }
  try {
    // Ghi bằng quyền người dùng, nên luật của bài vẫn áp dụng.
    await must(db.from("posts").update({ images: [...post.images, path] }).eq("id", id).eq("updated_at", post.updated_at).select("id").single());
  } catch (e) {
    await box.remove([path]);
    const { code, message } = e as { code?: string; message: string };
    return no(code === "P0001" ? message : "Bài vừa đổi trong lúc tải ảnh, thử lại.", 409);
  }
  return Response.json({ path });
}
