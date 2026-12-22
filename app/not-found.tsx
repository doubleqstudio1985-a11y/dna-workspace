import Link from "next/link";
export default function NotFound() {
  return (
    <main className="login"><div>
      <h1>Không tìm thấy trang</h1>
      <p className="note">Mục này đã bị xoá, hoặc bạn không ở trong dự án đó.</p>
      <Link className="btn pri" href="/">Về Hôm nay</Link>
    </div></main>
  );
}
