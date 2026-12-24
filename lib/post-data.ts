import "server-only";
import type { FormProject } from "@/components/post-form";
import { readAll } from "./data";
import { must, type Db } from "./supabase";
import type { Campaign, Member, Post, PostSource, Profile, Project } from "./types";

/** Phần chung của các trang bài đăng. Truyền client của người dùng để RLS lọc. */
export async function postWorld(db: Db, me: Profile) {
  const [projects, members, people, campaigns] = await Promise.all([
    must(db.from("projects").select("id, name, client, color, archived").order("name")) as Promise<Project[]>,
    must(db.from("project_members").select("*")) as Promise<Member[]>,
    must(db.from("profiles").select("id, full_name, active").order("full_name")) as Promise<Profile[]>,
    readAll<Campaign>((a, b) => db.from("campaigns").select("*").order("created_at", { ascending: false }).order("id").range(a, b)),
  ]);
  const lead = (pid: string) => me.role === "quan_tri" || members.some((m) => m.project_id === pid && m.user_id === me.id && m.role === "lead");
  return {
    projects, active: projects.filter((p) => !p.archived), campaigns, lead,
    names: Object.fromEntries(people.map((p) => [p.id, p.full_name])) as Record<string, string>,
    team: (pid: string) => people.filter((u) => u.active && members.some((m) => m.project_id === pid && m.user_id === u.id)),
  };
}

export async function formProjects(db: Db, w: Awaited<ReturnType<typeof postWorld>>, only?: string): Promise<FormProject[]> {
  const list = only ? w.projects.filter((p) => p.id === only) : w.active;
  if (!list.length) return [];
  const used = await must(db.from("posts").select("project_id, source, author_name").in("project_id", list.map((p) => p.id)).order("created_at", { ascending: false }).limit(500)) as Post[];
  return list.map((p) => ({
    id: p.id, name: p.name, client: p.client, lead: w.lead(p.id), people: w.team(p.id).map(({ id, full_name }) => ({ id, full_name })), campaigns: w.campaigns.filter((c) => c.project_id === p.id),
    pages: Object.fromEntries((["dna", "khach", "doi_tac"] as PostSource[]).map((s) => [s, [...new Set(used.filter((x) => x.project_id === p.id && x.source === s).map((x) => x.author_name))].slice(0, 30)])),
  }));
}
