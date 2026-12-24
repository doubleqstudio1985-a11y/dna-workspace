"use server";
// Bài đăng và campaign. Quy trình duyệt nằm ở trigger guard_post; ở đây chỉ gọi bằng quyền người dùng.
import { after } from "next/server";
import { z } from "zod";
import { run, Say, uuid, type UserDb } from "@/lib/action";
import { BUCKET, reviewPost } from "@/lib/posts";
import { must, serviceDb } from "@/lib/supabase";
import { CHANNELS, type Post, type Profile, type Proposal } from "@/lib/types";

const https = z.url({ protocol: /^https$/, error: "Link cần bắt đầu bằng https://" }).max(2000);
const link = (s: string) => {
  const r = https.safeParse(s.trim());
  if (!r.success) throw new Say("Link cần bắt đầu bằng https://");
  return r.data;
};

const Fields = z.object({
  campaign_id: uuid.nullable(), source: z.enum(["dna", "khach", "doi_tac"]), author_name: z.string().trim().min(1).max(200),
  channel: z.enum(CHANNELS as [string, ...string[]]), title: z.string().trim().min(1).max(300), caption: z.string().max(20_000),
  link_url: z.string().nullable(), needs_client: z.boolean(), publish_at: z.iso.datetime().nullable(), assignee_id: uuid.nullable(),
}).strict();
const clean = <T extends { link_url?: string | null }>(v: T) => ("link_url" in v ? { ...v, link_url: v.link_url?.trim() ? link(v.link_url) : null } : v);

const lastBatch = async (db: UserDb, me: Profile, id: string) => {
  const { data } = await db.from("activity").select("batch_id").eq("post_id", id).eq("actor_id", me.id).order("id", { ascending: false }).limit(1).maybeSingle();
  return data?.batch_id as string | undefined;
};
const patch = async (db: UserDb, id: string, v: Partial<Post>) =>
  (await must(db.from("posts").update(v).eq("id", uuid.parse(id)).select("*").single())) as Post;
const startReview = async (id: string, me: Profile) => {
  await must(serviceDb().from("posts").update({ review_status: "dang_soat" }).eq("id", id).select("id"));
  after(() => reviewPost(id, me.id));
};

export async function createPost(projectId: string, v: z.input<typeof Fields>) {
  return run<{ id: string }>(async (db) =>
    (await must(db.from("posts").insert({ ...clean(Fields.parse(v)), project_id: uuid.parse(projectId) }).select("id").single())) as { id: string });
}
/** seen: bản người dùng đang nhìn khi bắt đầu sửa, để không đè lên bản người khác vừa lưu. */
export async function updatePost(id: string, v: Partial<z.input<typeof Fields>>, seen?: string) {
  return run(async (db, me) => {
    let q = db.from("posts").update(clean(Fields.partial().parse(v))).eq("id", uuid.parse(id));
    if (seen) q = q.eq("content_at", seen);
    const rows = await must(q.select("id")) as { id: string }[];
    if (!rows.length) throw new Say("Bài vừa được người khác sửa, hoặc bạn không có quyền sửa. Tải lại trang để xem bản mới.");
    return { undo: await lastBatch(db, me, id) };
  });
}
export async function deletePost(id: string) {
  return run(async (db) => {
    const p = await must(db.from("posts").delete().eq("id", uuid.parse(id)).select("id, project_id").single()) as Post;
    after(async () => {
      const box = serviceDb().storage.from(BUCKET), dir = `${p.project_id}/${p.id}`;
      const { data } = await box.list(dir);
      if (data?.length) await box.remove(data.map((f) => `${dir}/${f.name}`));
    });
  });
}
export async function removeImage(id: string, path: string) {
  return run(async (db, me) => {
    const p = await must(db.from("posts").select("images").eq("id", uuid.parse(id)).single()) as Post;
    // Giữ file trong kho tới khi xoá bài, để Hoàn tác còn ảnh.
    await patch(db, id, { images: p.images.filter((x) => x !== path) });
    return { undo: await lastBatch(db, me, id) };
  });
}

/* Quy trình */

export async function submitPost(id: string) {
  return run(async (db, me) => { await patch(db, id, { status: "cho_duyet" }); await startReview(id, me); });
}
export async function reviewPostAgain(id: string) {
  return run(async (db, me) => {
    // Đọc được bài qua RLS nghĩa là ở trong dự án.
    await must(db.from("posts").select("id").eq("id", uuid.parse(id)).single());
    await startReview(id, me);
  });
}
const move = (v: Partial<Post>) => async (id: string) => run(async (db, me) => { await patch(db, id, v); return { undo: await lastBatch(db, me, id) }; });
/** seen: bản Lead đang nhìn. Nội dung đổi sau đó thì không duyệt nhầm. */
export async function approvePost(id: string, seen: string) {
  return run(async (db, me) => {
    const p = await must(db.from("posts").select("needs_client").eq("id", uuid.parse(id)).single()) as Post;
    const rows = await must(db.from("posts").update({ status: p.needs_client ? "cho_khach" : "da_duyet" }).eq("id", id).eq("content_at", seen).select("id")) as { id: string }[];
    if (!rows.length) throw new Say("Nội dung bài vừa đổi hoặc bạn không có quyền duyệt. Tải lại trang rồi xem lại.");
    return { undo: await lastBatch(db, me, id) };
  });
}
export async function clientApproved(id: string, note: string) { return move({ status: "da_duyet", client_note: note.trim().slice(0, 1000) })(id); }
export async function returnPost(id: string, feedback: string) { return move({ status: "can_sua", feedback: feedback.trim().slice(0, 4000) })(id); }
export async function reopenPost(id: string) { return move({ status: "cho_duyet" })(id); }
export async function withdrawPost(id: string) { return move({ status: "nhap" })(id); }
export async function holdPost(id: string, reason: string) { return move({ hold_reason: reason.trim().slice(0, 500) })(id); }
export async function markPosted(id: string, url: string) {
  return run(async (db, me) => {
    await patch(db, id, { status: "da_dang", posted_url: url.trim() ? link(url) : null });
    return { undo: await lastBatch(db, me, id) };
  });
}
export async function unpost(id: string) { return move({ status: "da_duyet" })(id); }
export async function setPostedUrl(id: string, url: string) { return run(async (db) => void await patch(db, id, { posted_url: link(url) })); }

/* Thẻ AI soạn */

const Card = z.array(Fields.omit({ link_url: true })).min(1).max(30);
export async function applyPosts(id: string, posts: z.input<typeof Card>) {
  return run(async (db) => {
    const p = await must(db.from("proposals").select("kind").eq("id", uuid.parse(id)).single()) as Proposal;
    if (p.kind !== "tao_bai") throw new Say("Sai loại thẻ");
    return { undo: await must(db.rpc("apply_posts", { p_id: id, p_posts: Card.parse(posts) })) as string };
  });
}

/* Campaign */

const day = z.iso.date().nullable();
const CampaignFields = z.object({ name: z.string().trim().min(1).max(200), brief: z.string().max(20_000), start_on: day, end_on: day }).strict();
export async function saveCampaign(projectId: string, id: string | null, v: z.input<typeof CampaignFields>) {
  return run<{ id: string }>(async (db) => {
    const f = CampaignFields.parse(v);
    if (f.start_on && f.end_on && f.end_on < f.start_on) throw new Say("Ngày kết thúc phải sau ngày bắt đầu.");
    const q = id ? db.from("campaigns").update(f).eq("id", uuid.parse(id)) : db.from("campaigns").insert({ ...f, project_id: uuid.parse(projectId) });
    return (await must(q.select("id").single())) as { id: string };
  });
}
export async function deleteCampaign(id: string) {
  return run(async (db) => void await must(db.from("campaigns").delete().eq("id", uuid.parse(id)).select("id").single()));
}
