"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { fmtTime } from "@/lib/time";
import { STATUS, STATUSES, type Message, type Post, type Profile, type Proposal, type Task, type Widget } from "@/lib/types";
import { Avatar, isLate, Rich, TaskLink } from "./bits";
import { PostLink } from "./post-bits";
import { ProposalCard } from "./proposal";
import { CopyButton, useToast } from "./ui";

/** Quyền và người của từng dự án, dùng khi một khung chat có thẻ của nhiều dự án. */
export type Scope = Record<string, { name: string; lead: boolean; people: Profile[] }>;
export interface ChatProps {
  /** Không có projectId là chat riêng với AI ở trang Hôm nay. */
  projectId?: string; taskId?: string; me: Profile; lead: boolean; people: Profile[]; names: Record<string, string>;
  messages: Message[]; proposals: Proposal[]; tasks: Task[]; posts?: Post[]; hints?: string[]; more?: string;
  scope?: Scope; intro?: React.ReactNode; introAt?: number; attach?: (close: () => void) => React.ReactNode;
}

function WidgetView({ w, tasks, posts, names, scope }: { scope?: Scope; posts: Post[]; w: Widget; tasks: Task[]; names: Record<string, string> }) {
  if (w.type === "goi_y") return null;
  if (w.type === "tin_nhap") return <div className="tc"><span className="meta"><span className="pill">Tin nháp</span><span>App không tự gửi</span></span><p style={{ whiteSpace: "pre-wrap" }}>{w.text}</p><div className="row"><CopyButton text={w.text} label="Sao chép tin nhắn" /></div></div>;
  if (w.type === "bai") return <div className="stack tight">{posts.filter((x) => w.post_ids.includes(x.id)).sort((a, b) => w.post_ids.indexOf(a.id) - w.post_ids.indexOf(b.id)).map((x) => <PostLink key={x.id} post={x} names={names} />)}</div>;
  if (w.type === "tien_do") {
    const done = tasks.filter((t) => t.status === "xong").length, late = tasks.filter(isLate).length;
    return (
      <div className="tc">
        <b className="t">{done}/{tasks.length} việc xong{late ? `, ${late} trễ` : ""}</b>
        <span className="bar" aria-hidden style={{ background: "#0002" }}><i style={{ width: `${tasks.length ? (done / tasks.length) * 100 : 0}%`, background: "#111" }} /></span>
        <span className="row">{STATUSES.map((s) => { const n = tasks.filter((t) => t.status === s).length; return n > 0 && <span key={s} className={`pill ${s}`}>{STATUS[s]} {n}</span>; })}</span>
      </div>
    );
  }
  const list = w.type === "viec" ? w.task_ids.map((id) => tasks.find((t) => t.id === id)).filter((t): t is Task => !!t) : tasks.filter((t) => t.status === "cho_duyet");
  if (!list.length) return w.type === "hang_cho_duyet" ? <div className="tc"><span>Không có bài nào chờ duyệt.</span></div> : null;
  return <div className="stack tight">{list.map((t) => <TaskLink key={t.id} task={t} names={names} project={scope?.[t.project_id]?.name} />)}</div>;
}

export function Chat({ projectId, taskId, me, lead, people, names, messages, proposals, tasks, posts = [], hints = [], more, scope, intro, introAt = 0, attach }: ChatProps) {
  const router = useRouter(), toast = useToast();
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [ai, setAi] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [, start] = useTransition();
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), stick = useRef(true);
  const [panel, setPanel] = useState(false);
  const busy = sent !== null || ai !== null;
  const home = !projectId;
  const chips = busy ? [] : messages.at(-1)?.widgets.flatMap((w) => (w.type === "goi_y" ? w.options : [])) ?? [];

  // Chỉ kéo xuống cuối khi người dùng đang ở cuối, để không giật khi họ đọc tin cũ.
  const last = messages.at(-1)?.id;
  useEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [last, sent, ai, error, proposals.length]);

  const send = async (raw: string) => {
    const body = raw.trim();
    if (!body || busy) return;
    setText(""); setError(""); setSent(body); stick.current = true;
    let saved = false;
    try {
      const r = await fetch(home ? "/api/tro-ly" : "/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, taskId, text: body }) });
      if (!r.ok || !r.body) throw new Error((await r.json().catch(() => null))?.error ?? "Không gửi được tin, thử lại.");
      const read = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await read.read();
        buf += value ?? "";
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const l of lines.filter(Boolean)) {
          const e = JSON.parse(l) as { t: string; v?: string };
          if (e.t === "da_gui") { saved = true; setAi(""); start(() => { router.refresh(); setSent(null); }); }
          if (e.t === "chu") setAi(e.v!);
          if (e.t === "loi") setError(e.v!);
        }
        if (done) break;
      }
    } catch (e) {
      if (saved) setError("Mất kết nối khi chờ PM AI. Tin của bạn đã gửi.");
      else { setText(body); toast({ text: e instanceof TypeError ? "Mất mạng, tin chưa gửi. Thử lại." : (e as Error).message, bad: true }); }
    }
    // Bỏ bản xem trước cùng lúc với tin thật hiện ra, tránh chớp.
    start(() => { router.refresh(); setSent(null); setAi(null); });
    input.current?.focus({ preventScroll: true });
  };

  const at = /(?:^|\s)@([^@\n]{0,30})$/.exec(text);
  const found = at && !home ? ["PM AI", ...people.filter((p) => p.id !== me.id).map((p) => p.full_name)].filter((n) => n.toLowerCase().includes(at[1].toLowerCase())).slice(0, 6) : [];
  const tags = [...people.map((p) => p.full_name), "PM AI"];

  return (
    <>
      <div className="msgs" ref={box} role="log" aria-label="Tin nhắn" tabIndex={0} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
        {more && <Link className="btn sm" style={{ alignSelf: "center" }} href={more} scroll={false}>Xem tin cũ hơn</Link>}
        {!home && !messages.length && !busy && <p className="empty">{taskId ? "Chưa có trao đổi nào về việc này." : "Nhắn như trong group chat. PM AI đọc, soạn việc sẵn, bạn chỉ cần bấm."}</p>}
        {messages.map((m, i) => {
          const mine = m.author_id === me.id && m.kind === "user", cards = proposals.filter((p) => p.message_id === m.id);
          const who = m.kind === "user" ? names[m.author_id ?? ""] ?? "Người đã rời team" : "PM AI";
          return (
            <Fragment key={m.id}>{i === introAt && intro}
            <article className={`msg ${mine ? "me" : ""} ${m.mentions.includes(me.id) ? "tome" : ""} ${cards.length || m.widgets.length ? "wide" : ""}`}>
              <span className="who">{!mine && (m.kind === "user" ? <Avatar name={who} /> : <span className="av ai" aria-hidden>AI</span>)}{!mine && <span>{who}</span>}<time dateTime={m.created_at} suppressHydrationWarning>{fmtTime(m.created_at)}</time></span>
              <div className="bub"><Rich text={m.body} names={tags} /></div>
              {m.widgets.map((w, i) => <WidgetView key={i} scope={scope} posts={posts} w={w} tasks={tasks} names={names} />)}
              {cards.map((p) => <ProposalCard key={p.id} p={p} people={scope?.[p.project_id ?? ""]?.people ?? people} meId={me.id} lead={scope?.[p.project_id ?? ""]?.lead ?? lead} project={scope?.[p.project_id ?? ""]?.name} task={tasks.find((t) => t.id === p.payload.task_id)} />)}
            </article></Fragment>
          );
        })}
        {introAt >= messages.length && intro}
        {chips.length > 0 && <div className="row">{chips.map((c) => <button key={c} className="btn sm ghost" onClick={() => send(c)}>{c}</button>)}</div>}
        {sent !== null && <article className="msg me" style={{ opacity: .7 }}><span className="who">Đang gửi…</span><div className="bub">{sent}</div></article>}
        {ai !== null && <article className="msg"><span className="who"><span className="av ai" aria-hidden>AI</span>PM AI</span><div className="bub" aria-live="off">{ai || <span className="loading" role="status" aria-label="PM AI đang đọc"><i /><i /><i /></span>}</div></article>}
        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <div className="dock">
        {panel && attach?.(() => setPanel(false))}
        {found.length > 0 ? <div className="hints">{found.map((n) => <button key={n} className="btn sm" onClick={() => { setText(text.slice(0, text.length - at![1].length) + n + " "); input.current?.focus(); }}>@{n}</button>)}</div>
          : !text && !panel && hints.length > 0 && <div className="hints">{hints.map((h) => <button key={h} className="btn sm" disabled={busy} onClick={() => send(h)}>{h}</button>)}</div>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          {attach && <button type="button" className="btn clip" aria-expanded={panel} aria-label="Gửi proposal" onClick={() => setPanel(!panel)}><svg viewBox="0 0 24 24" aria-hidden><path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" /></svg></button>}
          <textarea ref={input} rows={1} value={text} maxLength={8000} onChange={(e) => setText(e.target.value)} aria-label="Nhắn tin" placeholder={home ? "Giao việc hoặc hỏi AI" : taskId ? "Trao đổi về việc này" : "Nhắn cho team hoặc PM AI, gõ @ để nhắc tên"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); void send(text); } }} />
          <button className="btn pri" disabled={busy || !text.trim()}>Gửi</button>
        </form>
      </div>
    </>
  );
}
