import { currentUser } from "@/lib/auth";
import { accessToken } from "@/lib/google";
import { friendly } from "@/lib/review";

/** Token ngắn hạn (chỉ quyền drive.file) để mở Google Picker trên trình duyệt. */
export async function POST() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Chưa đăng nhập" }, { status: 401 });
  try {
    return Response.json({ token: await accessToken(me.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: friendly(e) }, { status: 400 });
  }
}
