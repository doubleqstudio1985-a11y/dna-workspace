import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PostForm } from "@/components/post-form";
import { requireUser } from "@/lib/auth";
import { formProjects, postWorld } from "@/lib/post-data";
import { must, userDb } from "@/lib/supabase";
import { canEditPost, type Post } from "@/lib/types";

export const metadata: Metadata = { title: "Sửa bài" };

export default async function EditPost({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser(), { id } = await params;
  if (!z.guid().safeParse(id).success) notFound();
  const db = await userDb(), post = await must(db.from("posts").select("*").eq("id", id).maybeSingle()) as Post | null;
  if (!post) notFound();
  const w = await postWorld(db, me);
  if (!canEditPost(post, me.id, w.lead(post.project_id))) redirect(`/bai/${id}`);
  return <div className="page" style={{ maxWidth: 820 }}><h1>Sửa bài</h1><PostForm projects={await formProjects(db, w, post.project_id)} post={post} meId={me.id} /></div>;
}
