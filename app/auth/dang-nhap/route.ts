import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/lib/env";
import { userDb } from "@/lib/supabase";

/** Bắt đầu đăng nhập Google. Chỉ xin tên và email, không cần quản trị Google duyệt. */
export async function POST(req: NextRequest) {
  const next = String((await req.formData()).get("tiep") ?? "/");
  const db = await userDb();
  const { data, error } = await db.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${siteUrl()}/auth/callback?tiep=${encodeURIComponent(next)}`,
      // Gợi ý tài khoản dna.vn; việc chặn thật nằm ở trigger trong cơ sở dữ liệu.
      queryParams: { hd: "dna.vn", prompt: "select_account" },
    },
  });
  return NextResponse.redirect(error || !data.url ? `${siteUrl()}/dang-nhap?loi=he_thong` : data.url, 303);
}
