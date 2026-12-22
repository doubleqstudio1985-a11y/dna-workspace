import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { TaskMeta } from "@/components/bits";
import { Chat } from "@/components/chat";
import { TaskActions } from "@/components/task";
import { MarkRead } from "@/components/ui";
import { isLead, requireUser } from "@/lib/auth";
import { projectContext } from "@/lib/data";
import { must, userDb } from "@/lib/supabase";
import { fmtDue, fmtTime } from "@/lib/time";
import { STATUS, type Message, type Profile, type Proposal, type Task } from "@/lib/types";

interface Act { id: number; actor_id: string | null; via_ai: boolean; action: string; before: Task | null; after: Task | null; undone_at: string | null; created_at: string }

function describe(a: Act, names: Record<string, string>): string {
  if (a.action === "tao_viec") return "tạo việc";
  const b = a.before!, c = a.after;
  if (!c) return "xoá việc";
  const who = (t: Task) => names[t.assignee_id ?? ""] ?? (t.assignee_label || "chưa giao");
  const out: string[] = [];
  if (b.status !== c.status) out.push(`chuyển ${STATUS[b.status]} sang ${STATUS[c.status]}${c.waiting_on ? ` (chờ ${c.waiting_on})` : ""}`);
  if (b.due_at !== c.due_at) out.push(`đổi hạn từ ${fmtDue(b.due_at)} sang ${fmtDue(c.due_at)}`);
  if (who(b) !== who(c)) out.push(`giao cho ${who(c)}`);
  if (b.submission_url !== c.submission_url) out.push("cập nhật bài nộp");
  if (JSON.stringify(b.review) !== JSON.stringify(c.review) && c.review) out.push(`AI soát ${c.review.score}/100`);
  if (b.production_url !== c.production_url) out.push("lưu file production");
  if ((["title", "description", "phase", "category", "priority", "next_step", "acceptance"] as const).some((k) => b[k] !== c[k])) out.push("sửa nội dung việc");
  return out.join(", ");
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const db = await userDb();
  const { data: row } = await db.from("tasks").select("project_id").eq("id", id).maybeSingle();
  if (!row) notFound();
  const [ctx, msgs, log, all] = await Promise.all([
    projectContext(db, row.project_id),
    must(db.from("messages").select("*").eq("task_id", id).order("created_at", { ascending: false }).limit(200)) as Promise<Message[]>,
    must(db.from("activity").select("*").eq("task_id", id).order("id", { ascending: false }).limit(60)) as Promise<Act[]>,
    must(db.from("profiles").select("id, full_name")) as Promise<Profile[]>,
  ]);
  const task = ctx?.tasks.find((t) => t.id === id);
  if (!ctx || !task) notFound();
  const messages = msgs.reverse();
  const proposals = messages.length ? await must(db.from("proposals").select("*").eq("project_id", task.project_id).gte("created_at", messages[0].created_at).limit(1000)) as Proposal[] : [];
  const names = Object.fromEntries(all.map((p) => [p.id, p.full_name]));
  const lead = isLead(me, ctx.members, task.project_id);
  const history = log.map((a) => ({ a, text: describe(a, names) })).filter((x) => x.text);

  return (
    <div className="page">
      <title>{`${task.title} · DNA workspace`}</title>
      <MarkRead projectId={task.project_id} threadId={id} latest={messages.at(-1)?.id ?? ""} />
      <header className="stack">
        <Link href={`/du-an/${task.project_id}`} className="note">{ctx.project.name}{task.phase && `, ${task.phase}`}</Link>
        <h1 style={{ fontSize: "clamp(24px,3vw,36px)" }}>{task.title}</h1>
        <TaskMeta task={task} names={names} />
      </header>
      <div className="two">
        <div className="stack" style={{ gap: 16 }}>
          {task.status === "can_sua" && task.feedback && <section className="card"><h2>Cần sửa</h2><p style={{ whiteSpace: "pre-wrap" }}>{task.feedback}</p></section>}
          {(task.description || task.next_step || task.acceptance) && (
            <section className="card">
              {task.next_step && <div><h3>Bước tiếp theo</h3><p>{task.next_step}</p></div>}
              {task.description && <div><h3>Mô tả</h3><p style={{ whiteSpace: "pre-wrap" }}>{task.description}</p></div>}
              {task.acceptance && <div><h3>Tiêu chí nghiệm thu</h3><p style={{ whiteSpace: "pre-wrap" }}>{task.acceptance}</p></div>}
            </section>
          )}
          <TaskActions task={task} meId={me.id} lead={lead} people={ctx.people} phases={[...new Set(ctx.tasks.map((t) => t.phase).filter(Boolean))]} />
        </div>
        <div className="stack" style={{ gap: 16 }}>
          <section className="card thread" aria-labelledby="h-td">
            <h2 id="h-td">Trao đổi</h2>
            <Chat projectId={task.project_id} taskId={id} me={me} lead={lead} people={ctx.people} names={names} messages={messages} proposals={proposals} tasks={ctx.tasks} />
          </section>
          {history.length > 0 && (
            <details className="card"><summary style={{ cursor: "pointer", minHeight: 32 }}><b>Lịch sử thay đổi</b></summary>
              <ul className="stack tight" style={{ marginTop: 10 }}>{history.map(({ a, text }) => (
                <li key={a.id} className="note"><b>{names[a.actor_id ?? ""] ?? "Hệ thống"}</b> {text}{a.via_ai && " (qua thẻ AI)"}{a.undone_at && ", đã hoàn tác"}, <span suppressHydrationWarning>{fmtTime(a.created_at)}</span></li>))}</ul></details>
          )}
        </div>
      </div>
    </div>
  );
}
