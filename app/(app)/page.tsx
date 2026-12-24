import type { Metadata } from "next";
import Link from "next/link";
import { isLate, TaskLink } from "@/components/bits";
import type { Scope } from "@/components/chat";
import { HomeChat } from "@/components/home";
import { NoticeCard } from "@/components/notice";
import { PostLink } from "@/components/post-bits";
import { ProjectTabs } from "@/components/project";
import { homeContext, teamOf } from "@/lib/assistant";
import { isAdmin, requireUser } from "@/lib/auth";
import { readAll } from "@/lib/data";
import { connectionStatus, googleReady } from "@/lib/google";
import { must, userDb } from "@/lib/supabase";
import { fmtDay, fmtDue, fmtTime } from "@/lib/time";
import type { AssistantMessage, Message, Notice, Post, Profile, Proposal, Task } from "@/lib/types";

export const metadata: Metadata = { title: "Hôm nay" };

export default async function Today({ searchParams }: { searchParams: Promise<{ tin?: string }> }) {
  const me = await requireUser();
  const n = Math.min(500, Math.max(40, Number((await searchParams).tin) || 40));
  const db = await userDb();
  const [ctx, everyone, notices, mentions, reads, counts, talk, drive] = await Promise.all([
    homeContext(db, me),
    must(db.from("profiles").select("id, full_name")) as Promise<Profile[]>,
    must(db.from("notifications").select("*").order("created_at", { ascending: false }).limit(4)) as Promise<Notice[]>,
    must(db.from("messages").select("*").contains("mentions", [me.id]).order("created_at", { ascending: false }).limit(20)) as Promise<Message[]>,
    must(db.from("reads").select("thread_id, last_read_at")),
    readAll<{ project_id: string; status: string }>((a, b) => db.from("tasks").select("project_id, status").order("id").range(a, b)),
    must(db.from("assistant_messages").select("*").order("created_at", { ascending: false }).limit(n)) as Promise<AssistantMessage[]>,
    googleReady() ? connectionStatus(me.id) : "chua",
  ]);
  const { projects, open: tasks, posts, leadOf } = ctx;
  const active = new Map(projects.map((p) => [p.id, p]));
  const names = Object.fromEntries(everyone.map((p) => [p.id, p.full_name]));
  const mine = tasks.filter((t) => t.assignee_id === me.id);
  // Việc chờ duyệt hoặc bị chặn đang nằm ở người khác nên rời khỏi danh sách cần làm.
  const todo = mine.filter((t) => !["cho_duyet", "bi_chan"].includes(t.status));
  const waiting = mine.filter((t) => ["cho_duyet", "bi_chan"].includes(t.status));
  const approvals = tasks.filter((t) => t.status === "cho_duyet" && leadOf.has(t.project_id));
  const postWait = posts.filter((x) => x.status === "cho_duyet" && leadOf.has(x.project_id));
  const postMine = posts.filter((x) => (x.assignee_id ?? x.created_by) === me.id && ["nhap", "can_sua"].includes(x.status));
  const postToday = posts.filter((x) => x.publish_at && fmtDay(x.publish_at) === fmtDay(new Date()) && !["nhap", "can_sua", "cho_duyet"].includes(x.status));
  const seen = new Map(reads.map((r) => [r.thread_id, Date.parse(r.last_read_at)]));
  const unread = mentions.filter((m) => active.has(m.project_id) && Date.parse(m.created_at) > (seen.get(m.task_id ?? m.project_id) ?? 0));
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const card = (t: Task) => <li key={t.id}><TaskLink task={t} names={names} project={active.get(t.project_id)!.name} /></li>;
  const today = fmtDay(new Date());
  const [latest, ...older] = notices.filter((x) => fmtDay(x.created_at) === today || !x.read_at);

  const chat = talk.reverse();
  const cards = chat.length ? await must(db.from("proposals").select("*").eq("owner_id", me.id).gte("created_at", chat[0].created_at).order("created_at").limit(500)) as Proposal[] : [];
  const proposals = cards.map((p) => ({ ...p, message_id: p.assistant_message_id }));
  const messages = chat.map((m): Message => ({ ...m, project_id: "", task_id: null, author_id: m.kind === "user" ? me.id : null, mentions: [] }));
  // Lời chào nằm trước tin đầu tiên của hôm nay, sau hội thoại của những ngày trước.
  const first = chat.findIndex((m) => fmtDay(m.created_at) === today);
  const scope: Scope = Object.fromEntries(projects.map((p) => [p.id, { name: p.name, lead: leadOf.has(p.id), people: teamOf(ctx, p.id) }]));

  const late = todo.filter(isLate), soon = todo.filter((t) => !isLate(t) && t.due_at && fmtDay(t.due_at) === today);
  const blocked = tasks.filter((t) => t.status === "bi_chan" && leadOf.has(t.project_id));
  const wait = approvals.length + postWait.length, busy = todo.length + postMine.length;
  const postPicks = [
    ...postWait.map((p): [Post, string, string] => [p, "var(--lime)", `Chờ bạn duyệt${p.publish_at ? `, đăng ${fmtDue(p.publish_at)}` : ""}${p.review?.verdict === "Cần sửa" ? ", AI thấy có điểm cần sửa" : ""}`]),
    ...postMine.filter((p) => p.status === "can_sua").map((p): [Post, string, string] => [p, "#ffe27a", "Lead đã trả sửa"]),
  ];
  const picks: [Task, string, string][] = [
    ...late.map((t): [Task, string, string] => [t, "var(--red)", `Trễ, hạn ${fmtDue(t.due_at)}`]),
    ...approvals.map((t): [Task, string, string] => [t, "var(--lime)", `${names[t.assignee_id ?? ""] ?? "Có bài"} đang chờ bạn duyệt`]),
    ...blocked.map((t): [Task, string, string] => [t, "#ffe27a", `Bị chặn, chờ ${t.waiting_on}`]),
    ...soon.map((t): [Task, string, string] => [t, "#8f5cff", `Hạn ${fmtDue(t.due_at)}`]),
  ];
  const headline = !projects.length ? (isAdmin(me) ? "Mình bắt đầu bằng một dự án nhé?" : "Bạn chưa ở trong dự án nào.")
    : late.length ? `${late.length} việc của bạn đang trễ. Nên xử lý trước.`
      : wait ? `${wait} bài đang chờ bạn duyệt.`
        : soon.length ? `${soon.length} việc tới hạn hôm nay.`
          : busy ? `${busy} việc đang ở tay bạn, chưa có gì gấp.` : "Không có việc nào đang chờ bạn làm.";
  const hints = [
    ...(leadOf.size ? [`Giao việc${projects.length === 1 ? ` cho ${projects[0].name}` : ""}`] : []),
    "Hôm nay tôi nên làm gì trước?",
    ...(leadOf.size ? ["Bài nào đang chờ duyệt?"] : []),
    ...(projects.length ? ["Lên bài đăng tuần này"] : []),
    ...(isAdmin(me) ? ["Tạo dự án mới"] : []),
  ];

  return (
    <ProjectTabs home count={busy}
      chat={
        <section className="conv" aria-label="Trò chuyện riêng với PM AI">
          <span />
          <HomeChat me={me} lead={isAdmin(me)} people={ctx.people} names={names} messages={messages} proposals={proposals} tasks={tasks} posts={posts} scope={scope} hints={hints}
            planFor={projects.filter((p) => leadOf.has(p.id)).map((p) => ({ id: p.id, name: p.name }))} drive={drive === "ok"}
            more={talk.length === n && n < 500 ? `?tin=${n + 60}` : undefined}
            introAt={first < 0 ? chat.length : first}
            intro={
              <div className="hello">
                <span className="who"><span className="av ai" aria-hidden>AI</span>PM AI<span>{today}</span></span>
                <h1>{headline}</h1>
                {latest ? <NoticeCard key={latest.id} notice={latest} tasks={byId} leadOf={[...leadOf]} />
                  : picks.length + postPicks.length > 0 ? (
                    <div className="tc">{postPicks.slice(0, 3).map(([p, color, why]) => (
                      <Link key={p.id} className="d" href={`/duyet-bai?bai=${p.id}`}><span className="dot" style={{ background: color }} /><span><b>{p.title}</b><small suppressHydrationWarning>{why}, {p.author_name}</small></span><span aria-hidden>›</span></Link>))}
                    {picks.slice(0, Math.max(1, 3 - postPicks.length)).map(([t, color, why]) => (
                      <Link key={t.id} className="d" href={`/viec/${t.id}`}><span className="dot" style={{ background: color }} /><span><b>{t.title}</b><small suppressHydrationWarning>{why}, {active.get(t.project_id)!.name}</small></span><span aria-hidden>›</span></Link>))}</div>
                  ) : <p className="note">{projects.length ? "Nhắn việc cần giao, hoặc hỏi mình về bất kỳ dự án nào của bạn." : isAdmin(me) ? "Nhắn tên dự án và khách hàng, mình soạn sẵn để bạn bấm tạo." : "Nhờ Lead hoặc Quản trị thêm bạn vào dự án."}</p>}
                <p className="note">Chỉ bạn đọc được cuộc trò chuyện này.</p>
              </div>
            } />
        </section>
      }
      side={
        <aside className="side" aria-label="Việc và dự án">
          {wait > 0 && <section className="stack tight" aria-labelledby="h-app"><h2 id="h-app">Chờ bạn duyệt</h2><ul className="stack tight">{postWait.map((p) => <li key={p.id}><PostLink post={p} names={names} queue /></li>)}{approvals.map(card)}</ul></section>}
          {postMine.length > 0 && <section className="stack tight" aria-labelledby="h-bai"><h2 id="h-bai">Bài bạn đang viết</h2><ul className="stack tight">{postMine.map((p) => <li key={p.id}><PostLink post={p} names={names} /></li>)}</ul></section>}
          {postToday.length > 0 && <section className="stack tight" aria-labelledby="h-len"><h2 id="h-len">Lên sóng hôm nay</h2><ul className="stack tight">{postToday.map((p) => <li key={p.id}><PostLink post={p} names={names} /></li>)}</ul></section>}
          <section className="stack tight" aria-labelledby="h-mine">
            <h2 id="h-mine">Việc của tôi</h2>
            {todo.length ? <ul className="stack tight">{todo.map(card)}</ul>
              : <p className="empty">{projects.length ? "Việc mới được giao cho bạn sẽ hiện ở đây." : "Chưa có việc nào."}</p>}
            {waiting.length > 0 && <details className="stack"><summary className="btn">Đang chờ người khác ({waiting.length})</summary><ul className="stack tight" style={{ marginTop: 12 }}>{waiting.map(card)}</ul></details>}
          </section>
          {unread.length > 0 && (
            <section className="stack tight" aria-labelledby="h-men"><h2 id="h-men">Nhắc tên bạn</h2>
              <ul className="stack tight">{unread.map((m) => (
                <li key={m.id}><Link className="tc" href={m.task_id ? `/viec/${m.task_id}` : `/du-an/${m.project_id}`}>
                  <span className="meta"><span>{names[m.author_id ?? ""] ?? "PM AI"}</span><span>{active.get(m.project_id)!.name}</span><span suppressHydrationWarning>{fmtTime(m.created_at)}</span></span>
                  <span style={{ overflowWrap: "anywhere" }}>{m.body.slice(0, 200)}</span></Link></li>))}</ul>
            </section>
          )}
          {projects.some((p) => leadOf.has(p.id)) && (
            <section className="stack tight" aria-labelledby="h-pro"><h2 id="h-pro">Tiến độ dự án</h2>
              {projects.filter((p) => leadOf.has(p.id)).map((p) => {
                const all = counts.filter((c) => c.project_id === p.id), done = all.filter((c) => c.status === "xong").length;
                const lateHere = tasks.filter((t) => t.project_id === p.id && isLate(t)).length;
                return (
                  <Link key={p.id} className="card" href={`/du-an/${p.id}`} style={{ textDecoration: "none" }}>
                    <span className="row between"><h3>{p.name}</h3>{lateHere > 0 && <span className="pill late">{lateHere} trễ</span>}</span>
                    <span className="bar" aria-hidden><i style={{ width: `${all.length ? (done / all.length) * 100 : 0}%` }} /></span>
                    <span className="note">{all.length ? `${done}/${all.length} việc xong` : "Chưa có việc"}</span>
                  </Link>
                );
              })}
            </section>
          )}
          {older.length > 0 && <section className="stack tight" aria-labelledby="h-old"><h2 id="h-old">Tin trước đó</h2>{older.map((x) => <NoticeCard key={x.id} notice={x} tasks={byId} leadOf={[...leadOf]} compact />)}</section>}
        </aside>
      } />
  );
}
