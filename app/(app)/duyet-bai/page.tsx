import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { PostView } from "@/components/post";
import { PostLink } from "@/components/post-bits";
import { requireUser } from "@/lib/auth";
import { readAll } from "@/lib/data";
import { postWorld } from "@/lib/post-data";
import { must, userDb } from "@/lib/supabase";
import type { Post } from "@/lib/types";

export const metadata: Metadata = { title: "Duyệt bài" };

export default async function Queue({ searchParams }: { searchParams: Promise<{ bai?: string }> }) {
  const me = await requireUser(), db = await userDb(), { bai } = await searchParams;
  const [w, all] = await Promise.all([
    postWorld(db, me),
    readAll<Post>((a, b) => db.from("posts").select("*").in("status", ["nhap", "cho_duyet", "can_sua", "cho_khach"]).order("publish_at", { ascending: true, nullsFirst: false }).order("id").range(a, b)),
  ]);
  const active = new Set(w.active.map((p) => p.id)), posts = all.filter((p) => active.has(p.project_id));
  const mine = (p: Post) => (p.assignee_id ?? p.created_by) === me.id;
  const wait = posts.filter((p) => p.status === "cho_duyet" && w.lead(p.project_id));
  const client = posts.filter((p) => p.status === "cho_khach" && (w.lead(p.project_id) || mine(p)));
  const own = posts.filter((p) => mine(p) && !wait.includes(p) && !client.includes(p));
  const picked = z.guid().safeParse(bai).success ? bai : undefined;
  const queue = [...wait, ...client, ...own];
  const post = picked ? queue.find((p) => p.id === picked) ?? await must(db.from("posts").select("*").eq("id", picked).maybeSingle()) as Post | null : queue[0];
  const next = picked && post && !["cho_duyet", "cho_khach"].includes(post.status) ? wait[0] : undefined;
  const list = (title: string, xs: Post[], id: string) => xs.length > 0 && (
    <section className="stack tight" aria-labelledby={id}><h2 id={id}>{title}</h2><ul className="stack tight">{xs.map((p) => <li key={p.id}><PostLink post={p} names={w.names} queue on={p.id === post?.id} /></li>)}</ul></section>);
  return (
    <div className="page wide">
      <header className="row between"><h1>{wait.length ? `${wait.length} bài chờ bạn duyệt` : own.some((p) => p.status === "can_sua") ? "Có bài cần bạn sửa" : "Không có bài nào chờ bạn duyệt"}</h1>{w.active.length > 0 && <Link className="btn pri" href="/bai/moi">Tạo bài</Link>}</header>
      {queue.length || post ? (
        <div className="queue" data-open={picked ? "1" : undefined}>
          <aside className="stack" style={{ gap: 18 }} aria-label="Danh sách bài">{list("Chờ bạn duyệt", wait, "q1")}{list("Chờ khách duyệt", client, "q2")}{list("Bài của bạn", own, "q3")}</aside>
          <div className="stack detail">
            <Link className="btn sm back" href="/duyet-bai">Về danh sách</Link>
            {post ? <><div className="row between"><h2 style={{ fontSize: 26 }}><Link href={`/bai/${post.id}`} style={{ textDecoration: "none" }}>{post.title}</Link></h2>{next && <Link className="btn sm pri" href={`/duyet-bai?bai=${next.id}`}>Bài chờ duyệt tiếp theo</Link>}</div>
              <PostView key={post.id + post.content_at} post={post} meId={me.id} lead={w.lead(post.project_id)} names={w.names} project={w.projects.find((p) => p.id === post.project_id)?.name ?? ""} campaign={w.campaigns.find((c) => c.id === post.campaign_id)?.name} /></>
              : <p className="empty">Bài này đã bị xoá, hoặc bạn không ở trong dự án đó.</p>}
          </div>
        </div>
      ) : <p className="empty">{w.active.length ? "Bài gửi duyệt sẽ hiện ở đây. Tạo bài mới, hoặc nhờ AI ở trang Hôm nay lên bài cho cả tuần." : "Bạn cần ở trong một dự án để soạn và duyệt bài."}</p>}
    </div>
  );
}
