"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { answerStale, approveTask, rateNotice, readNotice, updateTask, commentTask } from "@/app/actions";
import { SIGNALS, type SignalCode } from "@/lib/signals";
import { fmtDue, fmtTime } from "@/lib/time";
import type { Notice, NoticeItem, Task } from "@/lib/types";
import { isLate } from "./bits";
import { CopyButton, useRun } from "./ui";

function Item({ i, task, lead }: { i: NoticeItem; task?: Task; lead: boolean }) {
  const [run, busy] = useRun();
  const [gone, setGone] = useState("");
  const href = i.post_id ? `/bai/${i.post_id}` : i.task_id ? `/viec/${i.task_id}` : `/du-an/${i.project_id}`;
  // Tin là ảnh chụp lúc gửi; nút chỉ hiện khi tình trạng đó còn đúng.
  const late = i.suggest_due && task && isLate(task);
  const code = i.signal as SignalCode;
  return (
    <li className="tc">
      <b className="t"><Link href={href}>{i.title}</Link></b>
      <span className="meta">{code in SIGNALS && <span className={`pill ${["tre_han", "bai_gap", "bai_qua_gio"].includes(code) ? "late" : ""}`}>{SIGNALS[code]}</span>}<span>{i.detail}</span></span>
      {i.draft && task?.status === "bi_chan" && <><p style={{ whiteSpace: "pre-wrap" }}>{i.draft}</p><div className="row"><CopyButton text={i.draft} label="Sao chép tin nhắn" /></div></>}
      {gone ? <span className="note" role="status">{gone}</span>
        : i.task_id && !task ? <span className="note">Việc này đã xong hoặc đã bỏ.</span>
          : task && (
            <div className="row">
              {task.status === "cho_duyet" && lead && <>
                {task.submission_url && <a className="btn sm" href={task.submission_url} target="_blank" rel="noopener noreferrer">Mở bài</a>}
                <button className="btn sm pri" disabled={busy} onClick={() => run(() => approveTask(task.id), "Đã duyệt", () => setGone("Đã duyệt"))}>Duyệt</button>
                <Link className="btn sm" href={`/viec/${task.id}#tra-sua`}>Trả sửa</Link></>}
              {late && task.status !== "cho_duyet" && (lead
                ? <button className="btn sm" disabled={busy} onClick={() => run(() => updateTask(task.id, { due_at: i.suggest_due }), "Đã dời hạn")}>Dời tới {fmtDue(i.suggest_due!)}</button>
                : <button className="btn sm" disabled={busy} onClick={() => run(() => commentTask(task.id, `Xin dời hạn tới ${fmtDue(i.suggest_due!)}.`), "Đã gửi vào trao đổi của việc", () => setGone("Đã xin dời hạn"))}>Xin dời tới {fmtDue(i.suggest_due!)}</button>)}
              {code === "dung_yen" && task.assignee_id && <>
                <button className="btn sm" disabled={busy} onClick={() => run(() => answerStale(task.id, "con_lam"), undefined, () => setGone("Đã ghi: vẫn đang làm"))}>Vẫn đang làm</button>
                <Link className="btn sm" href={`/viec/${task.id}#bi-chan`}>Bị chặn</Link>
                <button className="btn sm" disabled={busy} onClick={() => run(() => answerStale(task.id, "bo"), undefined, () => setGone("Đã đề nghị Lead bỏ việc này"))}>Đề nghị bỏ</button></>}
            </div>
          )}
    </li>
  );
}

export function NoticeCard({ notice: n, tasks, leadOf, compact }: { notice: Notice; tasks: Record<string, Task>; leadOf: string[]; compact?: boolean }) {
  const [run, busy] = useRun();
  const [all, setAll] = useState(false);
  useEffect(() => { if (!n.read_at && !compact) void readNotice(n.id).catch(() => {}); }, [n.id, n.read_at, compact]);
  const shown = all ? n.items : n.items.slice(0, compact ? 0 : 6);
  return (
    <section className="card" aria-label={n.title}>
      <div className="row between"><h2>{n.title}</h2><span className="note" suppressHydrationWarning>{n.kind === "ban_tin" ? "Bản tin sáng" : "Check in"}, {fmtTime(n.created_at)}</span></div>
      {n.body && !compact && <p style={{ whiteSpace: "pre-wrap" }}>{n.body}</p>}
      {shown.length > 0 && <ul className="stack tight">{shown.map((i) => <Item key={i.subject} i={i} task={i.task_id ? tasks[i.task_id] : undefined} lead={leadOf.includes(i.project_id)} />)}</ul>}
      <div className="row between">
        <span>{n.items.length > shown.length && <button className="btn sm" onClick={() => { setAll(true); void readNotice(n.id).catch(() => {}); }}>Xem {n.items.length - shown.length} mục{shown.length ? " nữa" : ""}</button>}</span>
        {!compact && <span className="row">{n.useful === null
          ? <><button className="btn sm ghost" disabled={busy} onClick={() => run(() => rateNotice(n.id, true), "Cảm ơn bạn")}>Có ích</button><button className="btn sm ghost" disabled={busy} onClick={() => run(() => rateNotice(n.id, false), "Đã ghi nhận. Tắt bớt loại nhắc trong Cá nhân nếu cần.")}>Không cần</button></>
          : <span className="note">{n.useful ? "Bạn thấy tin này có ích" : "Bạn không cần tin này"}</span>}</span>}
      </div>
    </section>
  );
}
