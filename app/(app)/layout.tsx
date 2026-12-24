import Link from "next/link";
import { Avatar, Logo } from "@/components/bits";
import { NewProject } from "@/components/forms";
import { FeedbackButton, Live, ModeButton, NavLink, Toasts } from "@/components/ui";
import { isAdmin, requireUser } from "@/lib/auth";
import { connectionStatus, googleReady } from "@/lib/google";
import { must, userDb } from "@/lib/supabase";
import type { Post, Project } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireUser();
  const db = await userDb();
  const [projects, notices, reads, recent, drive, posts, lead] = await Promise.all([
    must(db.from("projects").select("id, name, color").eq("archived", false).order("name")) as Promise<Project[]>,
    must(db.from("notifications").select("id").is("read_at", null)),
    must(db.from("reads").select("thread_id, last_read_at")),
    must(db.from("messages").select("project_id, author_id, created_at").is("task_id", null).order("created_at", { ascending: false }).limit(200)),
    googleReady() ? connectionStatus(me.id) : "chua",
    must(db.from("posts").select("project_id, assignee_id, created_by, status").in("status", ["cho_duyet", "can_sua"]).limit(1000)) as Promise<Post[]>,
    must(db.from("project_members").select("project_id").eq("user_id", me.id).eq("role", "lead")) as Promise<{ project_id: string }[]>,
  ]);
  const seen = new Map(reads.map((r) => [r.thread_id, Date.parse(r.last_read_at)]));
  const unread = new Set(recent.filter((m) => m.author_id !== me.id && Date.parse(m.created_at) > (seen.get(m.project_id) ?? 0)).map((m) => m.project_id));
  const active = new Set(projects.map((p) => p.id)), leads = new Set(lead.map((x) => x.project_id));
  const todo = posts.filter((x) => active.has(x.project_id) && (x.status === "cho_duyet" ? isAdmin(me) || leads.has(x.project_id) : (x.assignee_id ?? x.created_by) === me.id)).length;
  return (
    <Toasts>
      <Live />
      <div className="app">
        <nav className="rail" aria-label="Điều hướng chính">
          <Link href="/" aria-label="DNA workspace, về Hôm nay"><Logo /></Link>
          <div className="nav">
            <NavLink href="/" exact><span className="nm">Hôm nay</span>{notices.length > 0 && <span className="bd" aria-label={`${notices.length} tin chưa đọc`}>{notices.length}</span>}</NavLink>
            <NavLink href="/duyet-bai"><span className="nm">Duyệt bài</span>{todo > 0 && <span className="bd" aria-label={`${todo} bài cần bạn xử lý`}>{todo}</span>}</NavLink>
            <NavLink href="/lich-dang"><span className="nm">Lịch đăng</span></NavLink>
          </div>
          <div className="nav grow">
            <span className="cap">Dự án</span>
            {projects.map((p) => (
              <NavLink key={p.id} href={`/du-an/${p.id}`} style={{ "--pc": p.color } as React.CSSProperties}>
                <span className="dot" /><span className="nm">{p.name}</span>{unread.has(p.id) && <span className="un" role="img" aria-label="Có tin mới" />}
              </NavLink>
            ))}
            {isAdmin(me) && <NewProject />}
          </div>
          <div className="nav">
            <NavLink href="/nhom"><span className="nm">Nhóm</span></NavLink>
            {isAdmin(me) && <NavLink href="/quan-tri"><span className="nm">Quản trị</span></NavLink>}
            <NavLink href="/ca-nhan"><Avatar name={me.full_name} /><span className="nm">Cá nhân</span></NavLink>
          </div>
          <div className="row" style={{ flexWrap: "nowrap" }}><FeedbackButton /><ModeButton /></div>
        </nav>
        <main className="main">
          {drive === "ket_noi_lai" && <p className="banner" role="status">Kết nối Google Drive đã hết hạn. Việc của bạn vẫn còn nguyên. <a href="/api/google/connect">Kết nối lại</a></p>}
          {children}
        </main>
      </div>
    </Toasts>
  );
}
