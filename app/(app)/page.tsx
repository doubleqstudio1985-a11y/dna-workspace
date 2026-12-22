import type { Metadata } from "next";
import Link from "next/link";
import { isLate, TaskLink } from "@/components/bits";
import { NoticeCard } from "@/components/notice";
import { isAdmin, requireUser } from "@/lib/auth";
import { readAll } from "@/lib/data";
import { must, userDb } from "@/lib/supabase";
import { fmtDay, fmtTime } from "@/lib/time";
import type { Member, Message, Notice, Profile, Project, Task } from "@/lib/types";

export const metadata: Metadata = { title: "Hôm nay" };

export default async function Today() {
  const me = await requireUser();
  const db = await userDb();
  const [projects, members, people, open, notices, mentions, reads, counts] = await Promise.all([
    must(db.from("projects").select("id, name, color").eq("archived", false).order("name")) as Promise<Project[]>,
    must(db.from("project_members").select("*")) as Promise<Member[]>,
    must(db.from("profiles").select("id, full_name")) as Promise<Profile[]>,
    readAll<Task>((a, b) => db.from("tasks").select("*").neq("status", "xong").order("due_at", { ascending: true, nullsFirst: false }).order("id").range(a, b)),
    must(db.from("notifications").select("*").order("created_at", { ascending: false }).limit(4)) as Promise<Notice[]>,
    must(db.from("messages").select("*").contains("mentions", [me.id]).order("created_at", { ascending: false }).limit(20)) as Promise<Message[]>,
    must(db.from("reads").select("thread_id, last_read_at")),
    readAll<{ project_id: string; status: string }>((a, b) => db.from("tasks").select("project_id, status").order("id").range(a, b)),
  ]);
  const active = new Map(projects.map((p) => [p.id, p]));
  const names = Object.fromEntries(people.map((p) => [p.id, p.full_name]));
  const leadOf = new Set(isAdmin(me) ? projects.map((p) => p.id) : members.filter((m) => m.user_id === me.id && m.role === "lead").map((m) => m.project_id));
  const tasks = open.filter((t) => active.has(t.project_id));
  const mine = tasks.filter((t) => t.assignee_id === me.id);
  // Việc chờ duyệt hoặc bị chặn đang nằm ở người khác nên rời khỏi danh sách cần làm.
  const todo = mine.filter((t) => !["cho_duyet", "bi_chan"].includes(t.status));
  const waiting = mine.filter((t) => ["cho_duyet", "bi_chan"].includes(t.status));
  const approvals = tasks.filter((t) => t.status === "cho_duyet" && leadOf.has(t.project_id));
  const seen = new Map(reads.map((r) => [r.thread_id, Date.parse(r.last_read_at)]));
  const unread = mentions.filter((m) => active.has(m.project_id) && Date.parse(m.created_at) > (seen.get(m.task_id ?? m.project_id) ?? 0));
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const card = (t: Task) => <li key={t.id}><TaskLink task={t} names={names} project={active.get(t.project_id)!.name} /></li>;
  const today = fmtDay(new Date());
  const [latest, ...older] = notices.filter((n) => fmtDay(n.created_at) === today || !n.read_at);

  return (
    <div className="page">
      <header className="stack tight">
        <p className="note">{today}</p>
        <h1>{todo.length ? `${todo.length} việc đang ở tay bạn` : "Không có việc nào đang chờ bạn làm"}</h1>
      </header>
      {latest && <NoticeCard key={latest.id} notice={latest} tasks={byId} leadOf={[...leadOf]} />}
      <div className="two">
        <section className="stack" aria-labelledby="h-mine">
          <h2 id="h-mine">Việc của tôi</h2>
          {todo.length ? <ul className="stack">{todo.map(card)}</ul>
            : <p className="empty">{projects.length ? "Việc mới được giao cho bạn sẽ hiện ở đây." : "Bạn chưa ở trong dự án nào. Nhờ Lead hoặc Quản trị thêm bạn vào."}</p>}
          {waiting.length > 0 && <details className="stack"><summary className="btn">Đang chờ người khác ({waiting.length})</summary><ul className="stack" style={{ marginTop: 12 }}>{waiting.map(card)}</ul></details>}
        </section>
        <div className="stack" style={{ gap: 20 }}>
          {approvals.length > 0 && <section className="stack" aria-labelledby="h-app"><h2 id="h-app">Chờ bạn duyệt</h2><ul className="stack">{approvals.map(card)}</ul></section>}
          {unread.length > 0 && (
            <section className="stack" aria-labelledby="h-men"><h2 id="h-men">Nhắc tên bạn</h2>
              <ul className="stack">{unread.map((m) => (
                <li key={m.id}><Link className="tc" href={m.task_id ? `/viec/${m.task_id}` : `/du-an/${m.project_id}`}>
                  <span className="meta"><span>{names[m.author_id ?? ""] ?? "PM AI"}</span><span>{active.get(m.project_id)!.name}</span><span suppressHydrationWarning>{fmtTime(m.created_at)}</span></span>
                  <span style={{ overflowWrap: "anywhere" }}>{m.body.slice(0, 200)}</span></Link></li>))}</ul>
            </section>
          )}
          {projects.some((p) => leadOf.has(p.id)) && (
            <section className="stack" aria-labelledby="h-pro"><h2 id="h-pro">Tiến độ dự án</h2>
              {projects.filter((p) => leadOf.has(p.id)).map((p) => {
                const all = counts.filter((c) => c.project_id === p.id), done = all.filter((c) => c.status === "xong").length;
                const late = tasks.filter((t) => t.project_id === p.id && isLate(t)).length;
                return (
                  <Link key={p.id} className="card" href={`/du-an/${p.id}`} style={{ textDecoration: "none" }}>
                    <span className="row between"><h3>{p.name}</h3>{late > 0 && <span className="pill late">{late} trễ</span>}</span>
                    <span className="bar" aria-hidden><i style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }} /></span>
                    <span className="note">{all.length ? `${done}/${all.length} việc xong` : "Chưa có việc"}</span>
                  </Link>
                );
              })}
            </section>
          )}
          {older.length > 0 && <section className="stack" aria-labelledby="h-old"><h2 id="h-old">Tin trước đó</h2>{older.map((n) => <NoticeCard key={n.id} notice={n} tasks={byId} leadOf={[...leadOf]} compact />)}</section>}
        </div>
      </div>
    </div>
  );
}
