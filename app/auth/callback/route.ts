import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/lib/env";
import { userDb } from "@/lib/supabase";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const next = q.get("tiep") ?? "/";
  // Chỉ nhận đường dẫn trong app: "//evil.com" và "/\evil.com" đều bị loại.
  const path = /^\/(?![/\\])/.test(next) ? next : "/";
  const out = (loi: string) => NextResponse.redirect(`${siteUrl()}/dang-nhap?loi=${loi}`);
  const code = q.get("code");
  if (!code) {
    // Trigger handle_new_user từ chối: Supabase trả nguyên câu của trigger, bản cũ trả "Database error saving new user".
    return out(/chưa được mời|không thuộc dna\.vn|chỉ đăng nhập bằng google|saving new user/i.test(q.get("error_description") ?? "") ? "khong_duoc_moi" : q.get("error") === "access_denied" ? "huy" : "he_thong");
  }
  const db = await userDb();
  const { data, error } = await db.auth.exchangeCodeForSession(code);
  if (error) return out("he_thong");
  const { data: p } = await db.from("profiles").select("active").eq("id", data.user.id).maybeSingle();
  if (!p?.active) { await db.auth.signOut(); return out("khoa"); }
  return NextResponse.redirect(siteUrl() + path);
}
