"use client";
import { useState } from "react";
import { STATUS, STATUSES, type Profile, type Task } from "@/lib/types";
import { isLate, TaskLink } from "./bits";
import { TaskFormButton } from "./forms";

/** Trên điện thoại chat và danh sách việc chia hai tab; trên máy tính hiện cạnh nhau. */
export function ProjectTabs({ count, chat, side, home }: { home?: boolean; count: number; chat: React.ReactNode; side: React.ReactNode }) {
  const [tab, setTab] = useState("chat");
  return (
    <div className={home ? "proj home" : "proj"} data-tab={tab}>
      <div className="seg tabs"><button aria-pressed={tab === "chat"} onClick={() => setTab("chat")}>Chat</button><button aria-pressed={tab === "viec"} onClick={() => setTab("viec")}>Việc ({count})</button></div>
      {chat}{side}
    </div>
  );
}

export function TaskList({ projectId, tasks, meId, lead, people, names }: { projectId: string; tasks: Task[]; meId: string; lead: boolean; people: Profile[]; names: Record<string, string> }) {
  const [who, setWho] = useState<"me" | "all">(tasks.some((t) => t.assignee_id === meId && t.status !== "xong") ? "me" : "all");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const base = tasks.filter((t) => (who === "all" || t.assignee_id === meId) && (!q || t.title.toLowerCase().includes(q.toLowerCase())));
  const list = base.filter((t) => status === "tre" ? isLate(t) : status ? t.status === status : t.status !== "xong");
  const phases = [...new Set(tasks.map((t) => t.phase).filter(Boolean))];
  const groups = [...new Set(list.map((t) => t.phase))];
  return (
    <aside className="side" aria-label="Danh sách việc">
      <div className="row between"><h2>Việc</h2>{lead && <TaskFormButton className="btn sm pri" projectId={projectId} people={people} phases={phases}>Thêm việc</TaskFormButton>}</div>
      <div className="seg"><button aria-pressed={who === "me"} onClick={() => setWho("me")}>Của tôi</button><button aria-pressed={who === "all"} onClick={() => setWho("all")}>Cả dự án</button></div>
      <div className="g2" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <input className="in" type="search" placeholder="Tìm việc" aria-label="Tìm việc" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="in" aria-label="Lọc trạng thái" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Chưa xong</option><option value="tre">Đang trễ</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS[s]}</option>)}
        </select>
      </div>
      {!list.length && <p className="empty">{tasks.length ? "Không có việc nào khớp." : lead ? "Chưa có việc. Giao trong chat, bấm Thêm việc, hoặc tạo từ proposal." : "Dự án chưa có việc nào."}</p>}
      {groups.map((g) => (
        <section key={g} className="stack tight">{(groups.length > 1 || g) && <h3>{g || "Chưa chia phase"}</h3>}
          <ul className="stack tight">{list.filter((t) => t.phase === g).map((t) => <li key={t.id}><TaskLink task={t} names={names} /></li>)}</ul></section>
      ))}
    </aside>
  );
}
