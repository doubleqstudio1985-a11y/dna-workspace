"use client";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="page">
      <h1>Trang này chưa tải được</h1>
      <p className="note">Dữ liệu của bạn vẫn an toàn. Thử tải lại; nếu vẫn lỗi thì báo Quản trị.</p>
      <div className="row"><button className="btn pri" onClick={reset}>Thử lại</button></div>
    </div>
  );
}
