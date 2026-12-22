"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { fmtTime } from "@/lib/time";
import { STATUS, STATUSES, type Message, type Profile, type Proposal, type Task, type Widget } from "@/lib/types";
import { Avatar, isLate, Rich, TaskLink } from "./bits";
import { ProposalCard } from "./proposal";
import { CopyButton, useToast } from "./ui";

export interface ChatProps {
  projectId: string; taskId?: string; me: Profile; lead: boolean; people: Profile[]; names: Record<string, string>;
  messages: Message[]; proposals: Proposal[]; tasks: Task[]; hints?: string[]; more?: string;
}

function WidgetView({ w, tasks, names }: { w: Widget; tasks: Task[]; names: Record<string, string> }) {
  if (w.type === "tin_nhap") return <div className="tc"><span className="meta"><span className="pill">Tin nháp</span><span>App không tự gửi</span></span><p style={{ whiteSpace: "pre-wrap" }}>{w.text}</p><div className="row"><CopyButton text={w.text} label="Sao chép tin nhắn" /></div></div>;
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
  return <div className="stack tight">{list.map((t) => <TaskLink key={t.id} task={t} names={names} />)}</div>;
}

export function Chat({ projectId, taskId, me, lead, people, names, messages, proposals, tasks, hints = [], more }: ChatProps) {
  const router = useRouter(), toast = useToast();
  const [text, setText] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [ai, setAi] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [, start] = useTransition();
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), stick = useRef(true);
  const busy = sent !== null || ai !== null;

  // Chỉ kéo xuống cuối khi người dùng đang ở cuối, để không giật khi họ đọc tin cũ.
  const last = messages.at(-1)?.id;
  useEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [last, sent, ai, error, proposals.length]);

  const send = async (raw: string) => {
    const body = raw.trim();
    if (!body || busy) return;
    setText(""); setError(""); setSent(body); stick.current = true;
    let saved = false;
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId, taskId, text: body }) });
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
  const found = at ? ["PM AI", ...people.filter((p) => p.id !== me.id).map((p) => p.full_name)].filter((n) => n.toLowerCase().includes(at[1].toLowerCase())).slice(0, 6) : [];
  const tags = [...people.map((p) => p.full_name), "PM AI"];

  return (
    <>
      <div className="msgs" ref={box} role="log" aria-label="Tin nhắn" tabIndex={0} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}>
        {more && <Link className="btn sm" style={{ alignSelf: "center" }} href={more} scroll={false}>Xem tin cũ hơn</Link>}
        {!messages.length && !busy && <p className="empty">{taskId ? "Chưa có trao đổi nào về việc này." : "Nhắn như trong group chat. PM AI đọc, soạn việc sẵn, bạn chỉ cần bấm."}</p>}
        {messages.map((m) => {
          const mine = m.author_id === me.id && m.kind === "user", cards = proposals.filter((p) => p.message_id === m.id);
          const who = m.kind === "user" ? names[m.author_id ?? ""] ?? "Người đã rời team" : "PM AI";
          return (
            <article key={m.id} className={`msg ${mine ? "me" : ""} ${m.mentions.includes(me.id) ? "tome" : ""} ${cards.length || m.widgets.length ? "wide" : ""}`}>
              <span className="who">{!mine && (m.kind === "user" ? <Avatar name={who} /> : <span className="av ai" aria-hidden>AI</span>)}{!mine && <span>{who}</span>}<time dateTime={m.created_at} suppressHydrationWarning>{fmtTime(m.created_at)}</time></span>
              <div className="bub"><Rich text={m.body} names={tags} /></div>
              {m.widgets.map((w, i) => <WidgetView key={i} w={w} tasks={tasks} names={names} />)}
              {cards.map((p) => <ProposalCard key={p.id} p={p} people={people} meId={me.id} lead={lead} task={tasks.find((t) => t.id === p.payload.task_id)} />)}
            </article>
          );
        })}
        {sent !== null && <article className="msg me" style={{ opacity: .7 }}><span className="who">Đang gửi…</span><div className="bub">{sent}</div></article>}
        {ai !== null && <article className="msg"><span className="who"><span className="av ai" aria-hidden>AI</span>PM AI</span><div className="bub" aria-live="off">{ai || <span className="loading" role="status" aria-label="PM AI đang đọc"><i /><i /><i /></span>}</div></article>}
        {error && <p className="err" role="alert">{error}</p>}
      </div>
      <div className="dock">
        {found.length > 0 ? <div className="hints">{found.map((n) => <button key={n} className="btn sm" onClick={() => { setText(text.slice(0, text.length - at![1].length) + n + " "); input.current?.focus(); }}>@{n}</button>)}</div>
          : !text && hints.length > 0 && <div className="hints">{hints.map((h) => <button key={h} className="btn sm" disabled={busy} onClick={() => send(h)}>{h}</button>)}</div>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
          <textarea ref={input} rows={1} value={text} maxLength={8000} onChange={(e) => setText(e.target.value)} aria-label="Nhắn tin" placeholder={taskId ? "Trao đổi về việc này" : "Nhắn cho team hoặc PM AI, gõ @ để nhắc tên"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); void send(text); } }} />
          <button className="btn pri" disabled={busy || !text.trim()}>Gửi</button>
        </form>
      </div>
    </>
  );
}
