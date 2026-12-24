import Link from "next/link";
import { fmtDue } from "@/lib/time";
import { POST_STATUS, type Post } from "@/lib/types";

export const postLate = (p: Pick<Post, "publish_at" | "status" | "hold_reason">) => !!p.publish_at && p.status !== "da_dang" && !p.hold_reason && Date.parse(p.publish_at) < Date.now();

export function PostPill({ post: p }: { post: Pick<Post, "status" | "hold_reason"> }) {
  return p.hold_reason && p.status !== "da_dang" ? <span className="pill bi_chan">Tạm dừng</span> : <span className={`pill ${p.status}`}>{POST_STATUS[p.status]}</span>;
}

/** queue: mở trong hàng duyệt, để xử lý xong thì qua bài kế tiếp. */
export function PostLink({ post: p, names, queue, on, href }: { post: Post; names: Record<string, string>; queue?: boolean; on?: boolean; href?: string }) {
  return (
    <Link className="tc" href={href ?? (queue ? `/duyet-bai?bai=${p.id}` : `/bai/${p.id}`)} aria-current={on ? "true" : undefined} scroll={false}>
      <b className="t">{p.title}</b>
      <span className="meta"><span>{p.author_name}, {p.channel}</span><span>{names[p.assignee_id ?? ""] ?? "Chưa giao"}</span>
        <span className={postLate(p) ? "late" : ""} suppressHydrationWarning>{p.publish_at ? fmtDue(p.publish_at) : "Chưa có giờ đăng"}</span>
        <PostPill post={p} />{p.status === "cho_duyet" && p.review && <span className={`pill ${p.review.verdict === "Đạt brief" ? "good" : "bi_chan"}`}>AI: {p.review.verdict}</span>}</span>
    </Link>
  );
}
