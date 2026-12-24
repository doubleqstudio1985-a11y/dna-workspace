import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PostView } from "@/components/post";
import { requireUser } from "@/lib/auth";
import { postWorld } from "@/lib/post-data";
import { must, userDb } from "@/lib/supabase";
import { fmtDue, fmtTime } from "@/lib/time";
import { POST_STATUS, type Post } from "@/lib/types";

interface Act { id: number; actor_id: string | null; via_ai: boolean; action: string; before: Post | null; after: Post | null; undone_at: string | null; created_at: string }

function describe(a: Act, names: Record<string, string>): string {
  if (a.action === "tao_bai") return "tạo bài";
  const b = a.before!, c = a.after!, out: string[] = [];
  if (b.status !== c.status) out.push(`chuyển ${POST_STATUS[b.status]} sang ${POST_STATUS[c.status]}${c.status === "can_sua" ? `: ${c.feedback}` : c.client_note && c.client_note !== b.client_note ? ` (${c.client_note})` : ""}`);
  if (b.hold_reason !== c.hold_reason) out.push(c.hold_reason ? `tạm dừng: ${c.hold_reason}` : "bỏ tạm dừng");
  if (b.publish_at !== c.publish_at) out.push(`đổi giờ đăng từ ${b.publish_at ? fmtDue(b.publish_at) : "chưa có"} sang ${c.publish_at ? fmtDue(c.publish_at) : "chưa có"}`);
  if (b.assignee_id !== c.assignee_id) out.push(`giao cho ${names[c.assignee_id ?? ""] ?? "chưa ai"}`);
  if (b.content_at !== c.content_at) out.push("sửa nội dung");
  if (!b.review && c.review) out.push(`AI soát: ${c.review.verdict}`);
  if (b.posted_url !== c.posted_url && c.posted_url) out.push("lưu link bài đã đăng");
  return out.join(", ");
}

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser(), { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const db = await userDb(), post = await must(db.from("posts").select("*").eq("id", id).maybeSingle()) as Post | null;
  if (!post) notFound();
  const [w, log] = await Promise.all([postWorld(db, me), must(db.from("activity").select("*").eq("post_id", id).order("id", { ascending: false }).limit(80)) as Promise<Act[]>]);
  const project = w.projects.find((p) => p.id === post.project_id);
  const history = log.map((a) => ({ a, text: describe(a, w.names) })).filter((x) => x.text);
  return (
    <div className="page wide">
      <title>{`${post.title} · DNA workspace`}</title>
      <header className="stack tight"><Link className="note" href={`/lich-dang?du_an=${post.project_id}`}>Lịch đăng {project?.name}</Link><h1 style={{ fontSize: "clamp(24px,3vw,36px)" }}>{post.title}</h1></header>
      <PostView key={post.content_at} post={post} meId={me.id} lead={w.lead(post.project_id)} names={w.names} project={project?.name ?? ""} campaign={w.campaigns.find((c) => c.id === post.campaign_id)?.name} />
      {history.length > 0 && <details className="card"><summary style={{ cursor: "pointer", minHeight: 32 }}><b>Lịch sử bài</b></summary>
        <ul className="stack tight" style={{ marginTop: 10 }}>{history.map(({ a, text }) => <li key={a.id} className="note" style={{ overflowWrap: "anywhere" }}><b>{w.names[a.actor_id ?? ""] ?? "Hệ thống"}</b> {text}{a.via_ai && " (qua thẻ AI)"}{a.undone_at && ", đã hoàn tác"}, <span suppressHydrationWarning>{fmtTime(a.created_at)}</span></li>)}</ul></details>}
    </div>
  );
}
