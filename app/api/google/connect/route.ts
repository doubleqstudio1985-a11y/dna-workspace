import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { siteUrl } from "@/lib/env";
import { connectUrl, googleReady } from "@/lib/google";

export async function GET() {
  const me = await requireUser();
  if (!googleReady()) return NextResponse.redirect(`${siteUrl()}/ca-nhan?drive=chua_cai`);
  const state = randomBytes(24).toString("hex");
  const r = NextResponse.redirect(connectUrl(state, me.email));
  r.cookies.set("g_state", `${me.id}.${state}`, { httpOnly: true, sameSite: "lax", secure: siteUrl().startsWith("https"), maxAge: 600, path: "/api/google" });
  return r;
}
