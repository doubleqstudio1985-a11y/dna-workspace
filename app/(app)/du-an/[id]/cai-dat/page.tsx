import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ProjectSettings } from "@/components/settings";
import { isAdmin, isLead, requireUser } from "@/lib/auth";
import { projectContext } from "@/lib/data";
import { connectionStatus } from "@/lib/google";
import { must, userDb } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Cài đặt dự án" };

export default async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  const { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const db = await userDb();
  const [ctx, everyone, drive] = await Promise.all([projectContext(db, id), must(db.from("profiles").select("*").order("full_name")) as Promise<Profile[]>, connectionStatus(me.id)]);
  if (!ctx) notFound();
  if (!isLead(me, ctx.members, id)) redirect(`/du-an/${id}`);
  return (
    <div className="page" style={{ maxWidth: 820 }}>
      <header className="stack tight"><Link className="note" href={`/du-an/${id}`}>{ctx.project.name}</Link><h1>Cài đặt dự án</h1></header>
      <ProjectSettings key={ctx.project.playbook_updated_at} project={ctx.project} members={ctx.members} everyone={everyone} admin={isAdmin(me)} drive={drive} />
    </div>
  );
}
