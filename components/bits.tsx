import Link from "next/link";
import { initials } from "@/lib/people";
import { fmtDue } from "@/lib/time";
import { STATUS, type Task } from "@/lib/types";

export function Logo() {
  /* eslint-disable @next/next/no-img-element */
  return (
    <span className="logo">
      <img className="lw" src="/logo-white.svg" alt="DNA consulting" width={150} height={36} />
      <img className="lv" src="/logo-violet.svg" alt="" width={150} height={36} />
    </span>
  );
}

const COLORS = ["#cdf54a", "#c9c2ff", "#9fd8ff", "#ffb4a2", "#8ef0c0", "#ffe27a", "#ffc6e6", "#b9e3d9", "#ffd29a", "#d7f0ff"];
export function Avatar({ name }: { name: string }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return <span className="av" style={{ background: COLORS[h % COLORS.length] }} aria-hidden>{initials(name)}</span>;
}

/** Chữ có link bấm được và tên người được nhắc in đậm. */
export function Rich({ text, names = [] }: { text: string; names?: string[] }) {
  const tags = names.map((n) => "@" + n).sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(https://[^\\s<>"“”]+${tags.length ? "|" + tags.join("|") : ""})`, "g");
  return <>{text.split(re).map((s, i) => i % 2 === 0 ? s
    : s.startsWith("@") ? <span key={i} className="mn">{s}</span>
      : <a key={i} href={s} target="_blank" rel="noopener noreferrer">{s.length > 60 ? s.slice(0, 57) + "…" : s}</a>)}</>;
}

export const picName = (t: Pick<Task, "assignee_id" | "assignee_label">, names: Record<string, string>) =>
  (t.assignee_id && names[t.assignee_id]) || t.assignee_label || "Chưa giao";
export const isLate = (t: Pick<Task, "due_at" | "status">) => !!t.due_at && t.status !== "xong" && Date.parse(t.due_at) < Date.now();

export function TaskMeta({ task: t, names, project }: { task: Task; names: Record<string, string>; project?: string }) {
  return (
    <span className="meta">
      {project && <span>{project}</span>}
      <span>{picName(t, names)}</span>
      <span className={isLate(t) ? "late" : ""} suppressHydrationWarning>{isLate(t) && "Trễ, hạn "}{fmtDue(t.due_at)}</span>
      <span className={`pill ${t.status}`}>{STATUS[t.status]}{t.status === "bi_chan" && `: chờ ${t.waiting_on}`}</span>
      {t.priority === 1 && <span className="pill p1">Gấp</span>}
      {t.review && <span className={`pill ${t.review.score >= 80 ? "good" : "bi_chan"}`}>Soát {t.review.score}</span>}
    </span>
  );
}
export function TaskLink({ task, names, project }: { task: Task; names: Record<string, string>; project?: string }) {
  return (
    <Link className="tc" href={`/viec/${task.id}`}>
      <b className="t">{task.title}</b>
      <TaskMeta task={task} names={names} project={project} />
    </Link>
  );
}
