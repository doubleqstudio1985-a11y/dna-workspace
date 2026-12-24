"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { approvePost, clientApproved, deletePost, holdPost, markPosted, removeImage, reopenPost, returnPost, reviewPostAgain, setPostedUrl, submitPost, unpost, withdrawPost } from "@/app/bai-actions";
import { fmtDue, fmtTime } from "@/lib/time";
import { canEditPost, POST_SOURCE, type Post } from "@/lib/types";
import { Avatar, Rich } from "./bits";
import { postLate, PostPill } from "./post-bits";
import { AddImages } from "./post-form";
import { CopyButton, useRun } from "./ui";

const imgUrl = (path: string) => `/api/anh/${path}`;

function Watch() {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), 4000); return () => clearInterval(t); }, [router]);
  return null;
}

/** Tô những đoạn AI trích trong caption. */
function Caption({ text, quotes }: { text: string; quotes: string[] }) {
  const qs = [...new Set(quotes.filter(Boolean))].sort((a, b) => b.length - a.length).map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!qs.length) return <Rich text={text} />;
  return <>{text.split(new RegExp(`(${qs.join("|")})`, "g")).map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : <Rich key={i} text={s} />))}</>;
}

export function PostView({ post: p, meId, lead, names, project, campaign }: { post: Post; meId: string; lead: boolean; names: Record<string, string>; project: string; campaign?: string }) {
  const [run, busy] = useRun(), router = useRouter();
  const [fb, setFb] = useState<string | null>(null), [note, setNote] = useState(""), [url, setUrl] = useState(""), [why, setWhy] = useState("");
  const edit = canEditPost(p, meId, lead), mine = lead || [p.assignee_id, p.created_by].includes(meId);
  const r = p.review, checking = p.review_status === "dang_soat", bad = r?.checks.filter((c) => !c.ok).length ?? 0;
  const feedback = fb ?? (p.status === "cho_duyet" ? r?.feedback ?? "" : "");
  const partner = p.source === "doi_tac";
  const forClient = [`Anh/chị duyệt giúp bên em bài “${p.title}”.`, `Kênh: ${p.channel}, ${p.author_name}`, p.publish_at && `Dự kiến đăng: ${fmtDue(p.publish_at)}`, "", p.caption, p.link_url && `\nFile: ${p.link_url}`].filter((x) => x !== null).join("\n");
  const ret = (label: string, primary = false) => <button type="button" className={`btn ${primary ? "pri" : ""}`} disabled={busy || !feedback.trim()} onClick={() => run(() => returnPost(p.id, feedback), "Đã trả sửa", () => setFb(null))}>{label}</button>;
  const fbBox = (label: string) => <label className="f">{label}<textarea className="in" value={feedback} maxLength={4000} onChange={(e) => setFb(e.target.value)} placeholder="Viết góp ý nếu muốn trả sửa" /></label>;

  return (
    <div className="rev">
      <div className="stack">
        <article className="post">
          <header><Avatar name={p.author_name} /><span><b>{p.author_name}</b><small suppressHydrationWarning>{p.channel}, {p.publish_at ? fmtDue(p.publish_at) : "chưa có giờ đăng"}</small></span></header>
          {p.caption ? <p><Caption text={p.caption} quotes={r?.checks.filter((c) => !c.ok).map((c) => c.quote) ?? []} /></p> : <p className="note">Chưa có caption.</p>}
          {p.images.length > 0 && <div className="pics" data-n={Math.min(p.images.length, 4)}>{p.images.map((x, i) => (
            <figure key={x}><a href={imgUrl(x)} target="_blank" rel="noopener noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imgUrl(x)} alt={`Hình ${i + 1} của bài ${p.title}`} loading="lazy" /></a>
              {edit && <button type="button" className="btn sm" aria-label={`Bỏ hình ${i + 1}`} disabled={busy} onClick={() => run(() => removeImage(p.id, x), "Đã bỏ hình")}>×</button>}</figure>))}</div>}
          {p.link_url && <p><Rich text={p.link_url} /></p>}
        </article>
        <div className="row">
          {edit && <Link className="btn sm" href={`/bai/${p.id}/sua`}>Sửa bài</Link>}
          {edit && <AddImages postId={p.id} left={10 - p.images.length} />}
          {p.caption && <CopyButton text={p.caption} label="Sao chép caption" />}
          {(lead || (p.created_by === meId && p.status === "nhap")) && <button className="btn sm bad" disabled={busy} onClick={() => { if (confirm(`Xoá bài “${p.title}” và hình trong bài? Không khôi phục được.`)) run(() => deletePost(p.id), "Đã xoá bài", () => router.push("/lich-dang")); }}>Xoá</button>}
        </div>
      </div>

      <div className="stack">
        <div className="meta"><PostPill post={p} /><span>{project}{campaign && `, ${campaign}`}</span><span>{POST_SOURCE[p.source]}</span><span>{names[p.assignee_id ?? ""] ?? "Chưa giao"}</span>{postLate(p) && <span className="late" suppressHydrationWarning>Đã qua giờ đăng</span>}</div>

        {p.hold_reason && p.status !== "da_dang" && <section className="card"><h2>Đang tạm dừng</h2><p>{p.hold_reason}</p>{lead && <div className="row"><button className="btn pri" disabled={busy} onClick={() => run(() => holdPost(p.id, ""), "Đã bỏ tạm dừng")}>Cho đăng lại</button></div>}</section>}

        {p.status === "can_sua" && <section className="card"><h2>Cần sửa</h2><p style={{ whiteSpace: "pre-wrap" }}>{p.feedback}</p>{partner && <div className="row"><CopyButton text={p.feedback} label={`Sao chép góp ý gửi ${p.author_name}`} /></div>}</section>}

        {(r || checking || p.review_status) && (
          <section className="card" aria-label="AI soát bài">
            {checking ? <><Watch /><p role="status">AI đang soát bài theo brief…</p></> : p.review_status ? <p className="err">AI chưa soát được: {p.review_status}</p>
              : r && <><h2>{bad ? `${bad} điểm cần xem` : "AI không thấy điểm cần sửa"}</h2><p>{r.summary}</p>
                <ul className="ck">{r.checks.map((c, i) => <li key={i} data-ok={c.ok}><span aria-hidden>{c.ok ? "✓" : "!"}</span><span>{!c.ok && <span className="sr">Chưa đạt: </span>}{c.text}{c.quote && <span className="note"> “{c.quote}”</span>}</span></li>)}</ul></>}
            {p.status !== "da_dang" && !checking && <div className="row"><button className="btn sm" disabled={busy} onClick={() => run(() => reviewPostAgain(p.id), "AI đang soát lại")}>Soát lại</button></div>}
          </section>
        )}

        {["nhap", "can_sua"].includes(p.status) && edit && <section className="card"><h2>{p.status === "nhap" ? "Bài đã sẵn sàng?" : "Sửa xong rồi?"}</h2><p className="note">AI soát theo brief trước, rồi Lead quyết định.</p>
          <div className="row"><button className="btn pri" disabled={busy || (!p.caption.trim() && !p.images.length && !p.link_url)} onClick={() => run(() => submitPost(p.id), "Đã gửi duyệt, AI đang soát")}>Gửi duyệt</button>
            {!r && !checking && p.caption.trim() && <button className="btn" disabled={busy} onClick={() => run(() => reviewPostAgain(p.id), "AI đang soát")}>Nhờ AI soát trước</button>}</div></section>}

        {p.status === "cho_duyet" && (lead
          ? <section className="card"><h2>Bạn quyết định</h2>{fbBox(partner ? `Góp ý gửi ${p.author_name}` : "Góp ý gửi người viết")}
            <div className="row">{bad > 0 && ret("Trả sửa", true)}<button className={`btn ${bad ? "" : "pri"}`} disabled={busy} onClick={() => run(() => approvePost(p.id, p.content_at), p.needs_client ? "Đã duyệt, chuyển sang chờ khách" : "Đã duyệt")}>{bad ? "Vẫn duyệt" : "Duyệt bài"}</button>{!bad && ret("Trả sửa")}</div>
            {p.needs_client && <p className="note">Duyệt xong, bài chuyển sang chờ khách.</p>}</section>
          : <section className="card"><h2>Đang chờ Lead duyệt</h2>{edit && <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => withdrawPost(p.id), "Đã rút về bản nháp")}>Rút về sửa tiếp</button></div>}</section>)}

        {p.status === "cho_khach" && <section className="card"><h2>Chờ khách duyệt</h2><p className="note">Gửi khách qua Zalo hoặc email, rồi ghi lại kết quả ở đây.</p>
          <div className="row"><CopyButton text={forClient} label="Sao chép tin gửi khách" /></div>
          {lead && <><label className="f">Ai duyệt, qua đâu<input className="in" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Ví dụ: chị Mai, Zalo 10:20" /></label>
            <div className="row"><button className="btn pri" disabled={busy || !note.trim()} onClick={() => run(() => clientApproved(p.id, note), "Đã ghi khách duyệt", () => setNote(""))}>Khách đã duyệt</button></div>
            {fbBox("Khách muốn sửa gì")}<div className="row">{ret("Khách yêu cầu sửa")}</div></>}</section>}

        {p.status === "da_duyet" && <section className="card"><h2>{p.publish_at ? <span suppressHydrationWarning>Lịch đăng {fmtDue(p.publish_at)}</span> : "Đã duyệt, chưa có giờ đăng"}</h2>
          <p className="note">App chưa tự đăng lên mạng xã hội. Đăng xong thì đánh dấu ở đây.</p>
          {mine && !p.hold_reason && <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(() => markPosted(p.id, url), "Đã đánh dấu đã đăng"); }}><label className="f">Link bài đã đăng<input className="in" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></label><div className="row"><button className="btn pri" disabled={busy}>Đã đăng</button></div></form>}</section>}

        {p.status === "da_dang" && <section className="card"><h2>Đã đăng</h2>{p.posted_url ? <p><Rich text={p.posted_url} /></p>
          : mine && <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(() => setPostedUrl(p.id, url), "Đã lưu link bài"); }}><label className="f">Link bài đã đăng, dùng cho báo cáo sau này<input className="in" type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></label><div className="row"><button className="btn pri" disabled={busy}>Lưu link</button></div></form>}
          {lead && <div className="row"><button className="btn sm" disabled={busy} onClick={() => run(() => unpost(p.id), "Đã chuyển về Đã duyệt")}>Chưa đăng, mở lại</button></div>}</section>}

        {(p.approved_at || p.client_ok_at) && <p className="note" suppressHydrationWarning>{p.approved_at && `${names[p.approved_by ?? ""] ?? "Lead"} duyệt lúc ${fmtTime(p.approved_at)}.`} {p.client_ok_at && `Khách duyệt lúc ${fmtTime(p.client_ok_at)}${p.client_note && `: ${p.client_note}`}.`}</p>}

        {lead && p.status !== "da_dang" && !p.hold_reason && <details className="card"><summary style={{ cursor: "pointer", minHeight: 32 }}><b>Tạm dừng bài này</b></summary>
          <form className="stack tight" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); run(() => holdPost(p.id, why), "Đã tạm dừng bài", () => setWhy("")); }}><label className="f">Lý do<input className="in" required maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Ví dụ: chờ xử lý phản hồi về thành phần" /></label><div className="row"><button className="btn" disabled={busy || !why.trim()}>Tạm dừng</button></div></form></details>}
        {lead && ["cho_khach", "da_duyet"].includes(p.status) && <div className="row"><button className="btn sm" disabled={busy} onClick={() => run(() => reopenPost(p.id), "Đã mở lại, bài quay về chờ duyệt")}>Mở lại để duyệt lại</button></div>}
      </div>
    </div>
  );
}
