import Link from "next/link";
import { notFound } from "next/navigation";
import { isLate } from "@/components/bits";
import { Chat } from "@/components/chat";
import { ProjectTabs, TaskList } from "@/components/project";
import { MarkRead } from "@/components/ui";
import { isLead, requireUser } from "@/lib/auth";
import { projectContext } from "@/lib/data";
import { must, userDb } from "@/lib/supabase";
import type { Message, Profile, Proposal } from "@/lib/types";
import { z } from "zod";

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tin?: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const n = Math.min(1000, Math.max(60, Number((await searchParams).tin) || 60));
  const db = await userDb();
  const [ctx, msgs, all] = await Promise.all([
    projectContext(db, id),
    must(db.from("messages").select("*").eq("project_id", id).is("task_id", null).order("created_at", { ascending: false }).limit(n)) as Promise<Message[]>,
    must(db.from("profiles").select("id, full_name")) as Promise<Profile[]>,
  ]);
  if (!ctx) notFound();
  const { project, tasks, people } = ctx;
  const messages = msgs.reverse();
  // Lấy theo mốc thời gian vì danh sách id dài sẽ vượt giới hạn độ dài URL.
  const proposals = messages.length ? await must(db.from("proposals").select("*").eq("project_id", id).gte("created_at", messages[0].created_at).order("created_at").limit(1000)) as Proposal[] : [];
  const names = Object.fromEntries(all.map((p) => [p.id, p.full_name]));
  const lead = isLead(me, ctx.members, id);
  const open = tasks.filter((t) => t.status !== "xong");
  const count = (s: string) => tasks.filter((t) => t.status === s).length;

  return (
    <ProjectTabs count={open.length}
      chat={
        <section className="conv" aria-label={`Chat dự án ${project.name}`}>
          <title>{`${project.name} · DNA workspace`}</title>
          <MarkRead projectId={id} threadId={id} latest={messages.at(-1)?.id ?? ""} />
          <header className="hero">
            <div className="row between">
              <h1>{project.name}{project.archived && <span className="pill" style={{ marginLeft: 10 }}>Đã lưu trữ</span>}</h1>
              <div className="row"><Link className="btn sm" href={`/lich-dang?du_an=${id}`}>Lịch đăng</Link>{lead && <><Link className="btn sm pri" href={`/du-an/${id}/tu-proposal`}>Tạo từ proposal</Link><Link className="btn sm" href={`/du-an/${id}/cai-dat`}>Cài đặt</Link></>}</div>
            </div>
            <div className="kpis">
              <div className="k hot"><b>{open.length}</b><span>Đang mở</span></div>
              <div className="k"><b>{tasks.filter(isLate).length}</b><span>Đang trễ</span></div>
              <div className="k"><b>{count("cho_duyet")}</b><span>Chờ duyệt</span></div>
              <div className="k"><b>{count("xong")}</b><span>Đã xong</span></div>
            </div>
          </header>
          <Chat projectId={id} me={me} lead={lead} people={people} names={names} messages={messages} proposals={proposals} tasks={tasks}
            more={msgs.length === n && n < 1000 ? `?tin=${n + 100}` : undefined}
            hints={lead ? ["@PM AI tình hình dự án thế nào?", "@PM AI có bài nào chờ duyệt?"] : ["@PM AI việc của tôi hôm nay là gì?", "@PM AI tình hình dự án thế nào?"]} />
        </section>
      }
      side={<TaskList projectId={id} tasks={tasks} meId={me.id} lead={lead} people={people} names={names} />} />
  );
}
