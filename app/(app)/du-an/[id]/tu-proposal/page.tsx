import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PlanForm } from "@/components/plan-form";
import { isLead, requireUser } from "@/lib/auth";
import { connectionStatus } from "@/lib/google";
import { must, userDb } from "@/lib/supabase";
import type { Member } from "@/lib/types";

export const metadata: Metadata = { title: "Tạo từ proposal" };

export default async function FromProposal({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const db = await userDb();
  const [{ data: p }, members, drive] = await Promise.all([db.from("projects").select("name").eq("id", id).maybeSingle(), must(db.from("project_members").select("*").eq("project_id", id)) as Promise<Member[]>, connectionStatus(me.id)]);
  if (!p) notFound();
  if (!isLead(me, members, id)) redirect(`/du-an/${id}`);
  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <header className="stack tight"><Link className="note" href={`/du-an/${id}`}>{p.name}</Link><h1>Tạo từ proposal</h1>
        <p className="note">AI đọc tài liệu và soạn danh sách việc theo phase vào chat dự án. Chưa có việc nào được tạo cho tới khi bạn bấm.</p></header>
      <PlanForm projectId={id} drive={drive === "ok"} />
    </div>
  );
}
