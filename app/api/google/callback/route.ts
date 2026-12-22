import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { saveConnection } from "@/lib/google";

export async function GET(req: NextRequest) {
  const me = await requireUser();
  const q = req.nextUrl.searchParams;
  const done = (s: string) => {
    const r = NextResponse.redirect(`${siteUrl()}/ca-nhan?drive=${s}`);
    r.cookies.set("g_state", "", { maxAge: 0, path: "/api/google" });
    return r;
  };
  const code = q.get("code");
  if (!code || !q.get("state") || req.cookies.get("g_state")?.value !== `${me.id}.${q.get("state")}`) return done("huy");
  try { await saveConnection(me.id, code); } catch (e) { console.error("[google]", e); return done("loi"); }
  return done("ok");
}
