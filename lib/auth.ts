import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { userDb } from "./supabase";
import type { Member, Profile } from "./types";

/** Người đang đăng nhập và còn hoạt động, hoặc null. */
export const currentUser = cache(async (): Promise<Profile | null> => {
  const db = await userDb();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data } = await db.from("profiles").select("*").eq("id", user.id).maybeSingle();
  return data?.active ? (data as Profile) : null;
});

export async function requireUser(): Promise<Profile> {
  const me = await currentUser();
  if (!me) redirect("/dang-nhap");
  return me;
}

export const isAdmin = (me: Profile) => me.role === "quan_tri";
export const isLead = (me: Profile, members: Member[], projectId: string) =>
  isAdmin(me) || members.some((m) => m.project_id === projectId && m.user_id === me.id && m.role === "lead");
