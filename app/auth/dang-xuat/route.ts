import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { userDb } from "@/lib/supabase";

export async function POST() {
  await (await userDb()).auth.signOut({ scope: "local" });
  return NextResponse.redirect(`${siteUrl()}/dang-nhap`, 303);
}
