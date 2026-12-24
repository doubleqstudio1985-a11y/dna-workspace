"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { invite, loadPlaybook, removeInvite, saveAppSettings, setMember, setProfile, updateProject } from "@/app/actions";
import { DEFAULTS } from "@/lib/signals";
import { fmtTime } from "@/lib/time";
import type { Member, Profile, Project } from "@/lib/types";
import { Avatar } from "./bits";
import { DriveButton } from "./drive";
import { useRun } from "./ui";

const LIMITS: Record<keyof typeof DEFAULTS, string> = {
  sap_han_gio: "Nhắc sắp hạn trước (giờ)", cho_duyet_gio: "Bài chờ duyệt quá (giờ làm việc)", dung_yen_gio: "Việc đứng yên quá (giờ)",
  bai_gap_gio: "Bài chưa duyệt trước giờ đăng (giờ)", bi_chan_ngay: "Bị chặn quá (ngày)", qua_tai_viec: "Quá tải từ (việc trong 2 ngày)", nhac_ten_gio: "Nhắc tên chưa đọc quá (giờ)",
};

export function ProjectSettings({ project: p, members, everyone, admin, drive }: { project: Project; members: Member[]; everyone: Profile[]; admin: boolean; drive: string }) {
  const [run, busy] = useRun();
  const router = useRouter();
  const [add, setAdd] = useState("");
  const [book, setBook] = useState(p.playbook_text ?? "");
  const inside = new Map(members.map((m) => [m.user_id, m.role]));
  const connect = <p className="note">Cần <a href="/api/google/connect">kết nối Google Drive</a> trước khi chọn file.</p>;
  return (
    <>
      <section className="card" aria-labelledby="s1"><h2 id="s1">Thông tin</h2>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => updateProject(p.id, { name: String(f.get("name")), client: String(f.get("client")), color: String(f.get("color")) }), "Đã lưu"); }}>
          <div className="g2"><label className="f">Tên dự án<input className="in" name="name" defaultValue={p.name} required maxLength={200} /></label>
            <label className="f">Khách hàng<input className="in" name="client" defaultValue={p.client} maxLength={200} /></label>
            <label className="f">Màu<input className="in" type="color" name="color" defaultValue={p.color} /></label></div>
          <div className="row"><button className="btn pri" disabled={busy}>Lưu</button></div>
        </form></section>

      <section className="card" aria-labelledby="s2"><h2 id="s2">Thành viên</h2>
        <ul className="stack tight">{everyone.filter((u) => inside.has(u.id)).map((u) => {
          const role = inside.get(u.id)!;
          return (
            <li key={u.id} className="row between"><span className="row"><Avatar name={u.full_name} />{u.full_name}{!u.active && <span className="pill">Đã khoá</span>}</span>
              <span className="row">
                {admin ? <select className="in" style={{ width: "auto" }} aria-label={`Vai trò của ${u.full_name}`} value={role} disabled={busy} onChange={(e) => run(() => setMember(p.id, u.id, e.target.value as "lead"), "Đã đổi vai trò")}><option value="lead">Lead dự án</option><option value="thanh_vien">Thành viên</option></select>
                  : <span className="pill">{role === "lead" ? "Lead dự án" : "Thành viên"}</span>}
                {(admin || role !== "lead") && <button className="btn sm bad" disabled={busy} onClick={() => { if (confirm(`Bỏ ${u.full_name} khỏi dự án? Việc đang mở của họ sẽ chuyển thành chưa có tài khoản phụ trách.`)) run(() => setMember(p.id, u.id, null), "Đã bỏ khỏi dự án"); }}>Bỏ</button>}
              </span></li>);
        })}</ul>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (add) run(() => setMember(p.id, add, "thanh_vien"), "Đã thêm vào dự án", () => setAdd("")); }}>
          <select className="in" style={{ flex: 1 }} aria-label="Chọn người để thêm" value={add} onChange={(e) => setAdd(e.target.value)}><option value="">Chọn người để thêm</option>{everyone.filter((u) => u.active && !inside.has(u.id)).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}</select>
          <button className="btn" disabled={busy || !add}>Thêm</button></form>
        <p className="note">Người chưa có tài khoản thì Quản trị mời trong trang Nhóm. Chỉ Quản trị đặt được Lead.</p></section>

      <section className="card" aria-labelledby="s3"><h2 id="s3">Playbook</h2>
        <p className="note">AI dùng playbook để soát bài và làm file production. Chưa có thì AI dùng chuẩn chung.</p>
        {p.playbook_updated_at && <p>{p.playbook_name ?? "Nội dung dán tay"}, cập nhật <span suppressHydrationWarning>{fmtTime(p.playbook_updated_at)}</span></p>}
        {drive === "ok" ? <div className="row"><DriveButton onPick={(f) => run(() => loadPlaybook(p.id, f[0].id), "Đã nạp playbook")}>Chọn từ Drive</DriveButton>
          {p.playbook_file_id && <button className="btn" disabled={busy} onClick={() => run(() => loadPlaybook(p.id, p.playbook_file_id!), "Đã cập nhật playbook")}>Đọc lại từ Drive</button>}</div> : connect}
        <details><summary className="btn sm">Xem hoặc dán nội dung</summary>
          <div className="stack" style={{ marginTop: 10 }}><textarea className="in" style={{ minHeight: 240 }} aria-label="Nội dung playbook" value={book} onChange={(e) => setBook(e.target.value)} maxLength={200000} />
            <div className="row"><button className="btn" disabled={busy || book === (p.playbook_text ?? "")} onClick={() => run(() => updateProject(p.id, { playbook_text: book.trim() || null }), "Đã lưu playbook")}>Lưu nội dung</button></div></div></details></section>

      <section className="card" aria-labelledby="s4"><h2 id="s4">Thư mục Drive</h2>
        <p className="note">File production được lưu vào đây. Người bấm tạo file cần có quyền sửa thư mục và chọn thư mục này một lần.</p>
        <p>{p.drive_folder_id ? <a href={`https://drive.google.com/drive/folders/${encodeURIComponent(p.drive_folder_id)}`} target="_blank" rel="noopener noreferrer">{p.drive_folder_name ?? "Thư mục dự án"}</a> : "Chưa chọn thư mục."}</p>
        {drive === "ok" ? <div className="row"><DriveButton folder onPick={(f) => run(() => updateProject(p.id, { drive_folder_id: f[0].id, drive_folder_name: f[0].name }), "Đã chọn thư mục")}>Chọn thư mục</DriveButton></div> : connect}</section>

      <section className="card" aria-labelledby="s5"><h2 id="s5">Khi nào AI nhắc</h2>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => updateProject(p.id, { settings: Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, Number(f.get(k))])) }), "Đã lưu ngưỡng nhắc"); }}>
          <div className="g2">{Object.entries(LIMITS).map(([k, label]) => <label key={k} className="f">{label}<input className="in" type="number" name={k} min={0.5} max={1000} step={0.5} required defaultValue={p.settings[k] ?? DEFAULTS[k as keyof typeof DEFAULTS]} /></label>)}</div>
          <div className="row"><button className="btn pri" disabled={busy}>Lưu ngưỡng</button></div></form></section>

      {admin && <section className="card" aria-labelledby="s6"><h2 id="s6">{p.archived ? "Dự án đang lưu trữ" : "Lưu trữ dự án"}</h2>
        <p className="note">Dự án lưu trữ rời khỏi danh sách và AI ngừng nhắc. Dữ liệu vẫn còn, mở lại được bất cứ lúc nào.</p>
        <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => updateProject(p.id, { archived: !p.archived }), p.archived ? "Đã mở lại dự án" : "Đã lưu trữ", () => { if (!p.archived) router.push("/"); })}>{p.archived ? "Mở lại dự án" : "Lưu trữ"}</button></div></section>}
    </>
  );
}

export interface InviteRow { id: string; email: string; full_name: string; role: string; invite_projects: { project_id: string }[] }
export function Team({ people, invites, projects, meId }: { people: Profile[]; invites: InviteRow[]; projects: Pick<Project, "id" | "name">[]; meId: string }) {
  const [run, busy] = useRun();
  const [picked, setPicked] = useState<Record<string, "lead" | "thanh_vien" | "">>({});
  const pn = new Map(projects.map((p) => [p.id, p.name]));
  return (
    <>
      <section className="card" aria-labelledby="t1"><h2 id="t1">Mời thành viên</h2>
        <form className="stack" onSubmit={(e) => {
          e.preventDefault(); const form = e.currentTarget, f = new FormData(form);
          run(() => invite({ email: String(f.get("email")), full_name: String(f.get("full_name")), role: String(f.get("role")) as "thanh_vien", projects: Object.entries(picked).flatMap(([id, role]) => (role ? [{ id, role }] : [])) }), "Đã mời. Nhắn họ vào app và đăng nhập bằng Google.", () => { form.reset(); setPicked({}); });
        }}>
          <div className="g2"><label className="f">Email @dna.vn<input className="in" type="email" name="email" required placeholder="ten@dna.vn" autoCapitalize="none" /></label>
            <label className="f">Tên hiển thị<input className="in" name="full_name" required maxLength={100} /></label>
            <label className="f">Vai trò<select className="in" name="role"><option value="thanh_vien">Thành viên</option><option value="quan_tri">Quản trị</option></select></label></div>
          {projects.length > 0 && <fieldset style={{ border: 0, padding: 0, margin: 0 }} className="stack tight"><legend className="note">Vào dự án nào</legend>
            {projects.map((p) => <label key={p.id} className="row between"><span>{p.name}</span><select className="in" style={{ width: "auto" }} value={picked[p.id] ?? ""} onChange={(e) => setPicked({ ...picked, [p.id]: e.target.value as "lead" })}><option value="">Không vào</option><option value="thanh_vien">Thành viên</option><option value="lead">Lead dự án</option></select></label>)}</fieldset>}
          <p className="note">Tên hiển thị trùng với tên đang ghi trên việc thì việc đó tự gắn vào tài khoản khi họ đăng nhập. App không gửi email mời.</p>
          <div className="row"><button className="btn pri" disabled={busy}>Mời</button></div></form></section>
      {invites.length > 0 && <section className="card" aria-labelledby="t2"><h2 id="t2">Đã mời, chưa đăng nhập</h2>
        <ul className="stack tight">{invites.map((i) => <li key={i.id} className="row between"><span style={{ overflowWrap: "anywhere" }}><b>{i.full_name || i.email}</b> <span className="note">{i.email}{i.invite_projects.length > 0 && `, ${i.invite_projects.map((x) => pn.get(x.project_id) ?? "dự án đã lưu trữ").join(", ")}`}</span></span><button className="btn sm bad" disabled={busy} onClick={() => run(() => removeInvite(i.id), "Đã huỷ lời mời")}>Huỷ mời</button></li>)}</ul></section>}
      <section className="card" aria-labelledby="t3"><h2 id="t3">Đang có tài khoản</h2>
        <ul className="stack tight">{people.map((u) => (
          <li key={u.id} className="row between"><span className="row"><Avatar name={u.full_name} /><span style={{ overflowWrap: "anywhere" }}><b>{u.full_name}</b> <span className="note">{u.email}</span></span></span>
            <span className="row"><select className="in" style={{ width: "auto" }} aria-label={`Vai trò của ${u.full_name}`} value={u.role} disabled={busy} onChange={(e) => { const role = e.target.value as "quan_tri"; if (u.id !== meId || confirm("Bỏ quyền Quản trị của chính bạn?")) run(() => setProfile(u.id, { role }), "Đã đổi vai trò"); }}><option value="thanh_vien">Thành viên</option><option value="quan_tri">Quản trị</option></select>
              {u.id !== meId && <button className={`btn sm ${u.active ? "bad" : ""}`} disabled={busy} onClick={() => run(() => setProfile(u.id, { active: !u.active }), u.active ? "Đã khoá tài khoản" : "Đã mở tài khoản")}>{u.active ? "Khoá" : "Mở lại"}</button>}</span></li>))}</ul></section>
    </>
  );
}

export function ProactiveSettings({ s }: { s: { proactive_enabled: boolean; brief_at: string; checkins_at: string[] } }) {
  const [run, busy] = useRun();
  return (
    <section className="card" aria-labelledby="a1"><h2 id="a1">AI chủ động</h2>
      <p>{s.proactive_enabled ? "Đang bật. AI gửi bản tin sáng và check in vào ngày làm việc." : "Đang tắt. App và chat vẫn dùng bình thường."}</p>
      <div className="row"><button className={`btn ${s.proactive_enabled ? "bad" : "pri"}`} disabled={busy} onClick={() => run(() => saveAppSettings({ proactive_enabled: !s.proactive_enabled }), s.proactive_enabled ? "Đã tắt AI chủ động" : "Đã bật AI chủ động")}>{s.proactive_enabled ? "Tắt AI chủ động" : "Bật AI chủ động"}</button></div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => saveAppSettings({ brief_at: String(f.get("b")), checkins_at: [...new Set(f.getAll("c").map(String).filter(Boolean))].sort() }), "Đã lưu giờ gửi"); }}>
        <div className="g2"><label className="f">Bản tin sáng<input className="in" type="time" name="b" required min="07:00" max="17:45" defaultValue={s.brief_at.slice(0, 5)} /></label>
          {[0, 1, 2].map((i) => <label key={i} className="f">Check in {i + 1}<input className="in" type="time" name="c" min="07:00" max="17:45" defaultValue={s.checkins_at[i]?.slice(0, 5) ?? ""} /></label>)}</div>
        <p className="note">Giờ Việt Nam. Lịch chạy mỗi 15 phút nên tin đến trong vòng 15 phút sau giờ đặt.</p>
        <div className="row"><button className="btn" disabled={busy}>Lưu giờ gửi</button></div></form></section>
  );
}
