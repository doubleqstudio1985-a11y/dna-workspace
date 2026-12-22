import type { Metadata } from "next";
import { Logo } from "@/components/bits";

export const metadata: Metadata = { title: "Đăng nhập" };

const ERRORS: Record<string, string> = {
  khong_duoc_moi: "Tài khoản này chưa vào được. DNA workspace chỉ nhận email @dna.vn đã được Quản trị mời. Hãy chọn đúng tài khoản công ty, hoặc nhờ Quản trị mời bạn.",
  khoa: "Tài khoản của bạn đã bị tạm khoá. Liên hệ Quản trị để mở lại.",
  huy: "Bạn đã huỷ đăng nhập. Bấm nút bên dưới để thử lại.",
  he_thong: "Chưa đăng nhập được do lỗi hệ thống. Thử lại sau ít phút.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ loi?: string; tiep?: string }> }) {
  const { loi, tiep } = await searchParams;
  return (
    <main className="login">
      <div>
        <Logo />
        <h1>Việc của dự án, gọn một chỗ.</h1>
        {loi && <p className="err" role="alert">{ERRORS[loi] ?? ERRORS.he_thong}</p>}
        <form action="/auth/dang-nhap" method="post">
          <input type="hidden" name="tiep" value={tiep ?? "/"} />
          <button className="btn pri" style={{ width: "100%", minHeight: 52 }}>Đăng nhập bằng Google</button>
        </form>
        <p className="note">Dùng tài khoản Google @dna.vn của bạn.</p>
      </div>
    </main>
  );
}
