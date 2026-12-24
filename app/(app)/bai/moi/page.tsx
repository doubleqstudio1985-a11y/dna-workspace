import type { Metadata } from "next";
import { z } from "zod";
import { PostForm } from "@/components/post-form";
import { requireUser } from "@/lib/auth";
import { formProjects, postWorld } from "@/lib/post-data";
import { userDb } from "@/lib/supabase";

export const metadata: Metadata = { title: "Tạo bài" };

export default async function NewPost({ searchParams }: { searchParams: Promise<{ du_an?: string; campaign?: string; ngay?: string }> }) {
  const me = await requireUser(), db = await userDb(), q = await searchParams;
  const projects = await formProjects(db, await postWorld(db, me));
  const project = projects.find((p) => p.id === q.du_an) ?? projects[0];
  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <h1>Tạo bài</h1>
      {project ? <PostForm projects={projects} meId={me.id} start={{ project: project.id, campaign: project.campaigns.find((c) => c.id === q.campaign)?.id, day: z.iso.date().safeParse(q.ngay).success ? q.ngay : undefined }} />
        : <p className="empty">Bạn cần ở trong một dự án để soạn bài. Nhờ Lead hoặc Quản trị thêm bạn vào.</p>}
    </div>
  );
}
