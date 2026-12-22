import type { Metadata } from "next";
import { Avatar } from "@/components/bits";
import { Team, type InviteRow } from "@/components/settings";
import { isAdmin, requireUser } from "@/lib/auth";
import { must, userDb } from "@/lib/supabase";
import type { Profile, Project } from "@/lib/types";

export const metadata: Metadata = { title: "Nhóm" };

export default async function TeamPage() {
  const me = await requireUser();
  const db = await userDb();
  const people = await must(db.from("profiles").select("*").order("full_name")) as Profile[];
  if (!isAdmin(me)) {
    return <div className="page" style={{ maxWidth: 820 }}><h1>Nhóm</h1><ul className="card">{people.filter((p) => p.active).map((p) => <li key={p.id} className="row between"><span className="row"><Avatar name={p.full_name} /><b>{p.full_name}</b></span><span className="note">{p.email}</span></li>)}</ul></div>;
  }
  const [invites, projects] = await Promise.all([
    must(db.from("invites").select("id, email, full_name, role, invite_projects(project_id)").is("accepted_at", null).order("created_at")) as unknown as Promise<InviteRow[]>,
    must(db.from("projects").select("id, name").eq("archived", false).order("name")) as Promise<Project[]>,
  ]);
  return <div className="page" style={{ maxWidth: 820 }}><h1>Nhóm</h1><Team people={people} invites={invites} projects={projects} meId={me.id} /></div>;
}
