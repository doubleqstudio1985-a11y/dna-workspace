import type { Metadata } from "next";
import { MySettings } from "@/components/me";
import { ModeButton } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { connectionStatus, googleReady } from "@/lib/google";
import { userDb } from "@/lib/supabase";

export const metadata: Metadata = { title: "Cá nhân" };
const DRIVE: Record<string, string> = {
  ok: "Đã kết nối Google Drive.", huy: "Chưa kết nối: bạn đã huỷ hoặc trang hết hạn. Thử lại.",
  loi: "Google không cấp quyền. Khi kết nối, nhớ tick ô cho phép truy cập Drive.", chua_cai: "Quản trị chưa cài kết nối Google Drive cho app.",
};

export default async function Me({ searchParams }: { searchParams: Promise<{ drive?: string }> }) {
  const me = await requireUser();
  const db = await userDb();
  const [{ data }, status, q] = await Promise.all([db.from("user_settings").select("*").eq("user_id", me.id).maybeSingle(), googleReady() ? connectionStatus(me.id) : "chua_cai", searchParams]);
  const text = { ok: "Đang kết nối.", chua: "Chưa kết nối.", ket_noi_lai: "Kết nối đã hết hạn.", chua_cai: "Chưa cài cho app." }[status];
  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <header className="stack tight"><h1>Cá nhân</h1><p className="note">{me.email}, {me.role === "quan_tri" ? "Quản trị" : "Thành viên"}</p></header>
      {q.drive && DRIVE[q.drive] && <p role="status" className={q.drive === "ok" ? "note" : "err"}>{DRIVE[q.drive]}</p>}
      <section className="card" aria-labelledby="g1"><h2 id="g1">Google Drive</h2>
        <p>{text}</p><p className="note">App chỉ đọc được file bạn tự chọn và file do app tạo. Không thấy phần còn lại trong Drive của bạn.</p>
        {status !== "chua_cai" && <div className="row"><a className={`btn ${status === "ok" ? "" : "pri"}`} href="/api/google/connect">{status === "chua" ? "Kết nối Google Drive" : "Kết nối lại"}</a></div>}</section>
      <MySettings me={me} s={data ?? { muted: [], email_enabled: true, push_enabled: true }} />
      <div className="row"><ModeButton /><form action="/auth/dang-xuat" method="post"><button className="btn sm">Đăng xuất</button></form></div>
    </div>
  );
}
