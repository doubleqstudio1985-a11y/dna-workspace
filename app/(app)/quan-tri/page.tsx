import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ProactiveSettings } from "@/components/settings";
import { isAdmin, requireUser } from "@/lib/auth";
import { readAll } from "@/lib/data";
import { must, serviceDb, userDb } from "@/lib/supabase";
import { fmtTime, vn } from "@/lib/time";
import type { Profile, Project } from "@/lib/types";

export const metadata: Metadata = { title: "Quản trị" };
const RUN: Record<string, string> = { dang_chay: "Đang chạy", xong: "Xong", loi: "Lỗi", da_tat: "Đang tắt" };
const PURPOSE: Record<string, string> = { chat: "Chat", phan_loai: "Phân loại tin", len_viec: "Tạo từ proposal", soat_bai: "Soát bài", production: "File production", ban_tin: "Bản tin sáng", check_in: "Check in" };
const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`;
interface Run { created_at: string; purpose: string; model: string; status: string; error: string | null; cost_usd: number }

export default async function Admin() {
  const me = await requireUser();
  if (!isAdmin(me)) redirect("/");
  const db = await userDb();
  const since = new Date(new Date().getTime() - 30 * 86400_000).toISOString();
  const [settings, runs, ai, feedback, people, archived, rated] = await Promise.all([
    must(db.from("app_settings").select("*").single()),
    must(db.from("schedule_runs").select("*").order("day", { ascending: false }).order("slot", { ascending: false }).limit(20)),
    readAll<Run>((a, b) => db.from("ai_runs").select("id, created_at, purpose, model, status, error, cost_usd").gte("created_at", since).order("id", { ascending: false }).range(a, b)),
    must(db.from("feedback").select("*").order("id", { ascending: false }).limit(50)),
    must(db.from("profiles").select("id, full_name")) as Promise<Profile[]>,
    must(db.from("projects").select("id, name").eq("archived", true).order("name")) as Promise<Project[]>,
    // Chỉ đếm số lượt đánh giá, không hiện tin riêng của ai. Đã kiểm tra Quản trị ở trên.
    must(serviceDb().from("notifications").select("useful").not("useful", "is", null).gte("created_at", since).limit(1000)),
  ]);
  const names = new Map(people.map((p) => [p.id, p.full_name]));
  const days = new Map<string, { n: number; cost: number; bad: number }>();
  const kinds = new Map<string, { n: number; cost: number }>();
  for (const r of ai) {
    const d = vn(r.created_at).day, a = days.get(d) ?? { n: 0, cost: 0, bad: 0 }, k = kinds.get(r.purpose) ?? { n: 0, cost: 0 };
    a.n++; a.cost += Number(r.cost_usd); if (r.status === "loi") a.bad++;
    k.n++; k.cost += Number(r.cost_usd);
    days.set(d, a); kinds.set(r.purpose, k);
  }
  const total = ai.reduce((s, r) => s + Number(r.cost_usd), 0), good = rated.filter((r) => r.useful).length;
  return (
    <div className="page">
      <h1>Quản trị</h1>
      <div className="kpis">
        <div className="k hot"><b>{usd(total)}</b><span>Chi phí AI 30 ngày</span></div>
        <div className="k"><b>{ai.length}</b><span>Lượt gọi AI</span></div>
        <div className="k"><b>{ai.filter((r) => r.status === "loi").length}</b><span>Lượt lỗi</span></div>
        <div className="k"><b>{rated.length ? `${Math.round((good / rated.length) * 100)}%` : "–"}</b><span>Tin AI có ích ({rated.length} lượt)</span></div>
      </div>
      <ProactiveSettings s={settings} />
      <section className="card" aria-labelledby="q1"><h2 id="q1">Lịch đã chạy</h2>
        {runs.length ? <div className="scroll"><table><thead><tr><th>Ngày</th><th>Khung</th><th>Kết quả</th><th className="n">Đã gửi</th><th>Ghi chú</th></tr></thead>
          <tbody>{runs.map((r) => <tr key={r.day + r.slot}><td>{r.day}</td><td>{r.slot}</td><td><span className={`pill ${r.status === "loi" ? "late" : ""}`}>{RUN[r.status]}</span></td><td className="n">{r.sent}</td><td>{r.detail}{r.attempts > 1 && ` (lần ${r.attempts})`}</td></tr>)}</tbody></table></div>
          : <p className="note">Lịch chưa chạy lần nào. Nếu đã qua 8:45 ngày làm việc, kiểm tra phần lịch trong README.</p>}</section>
      <section className="card" aria-labelledby="q2"><h2 id="q2">Chi phí AI theo ngày</h2>
        {days.size ? <div className="scroll"><table><thead><tr><th>Ngày</th><th className="n">Lượt</th><th className="n">Lỗi</th><th className="n">Chi phí</th></tr></thead><tbody>{[...days].map(([d, v]) => <tr key={d}><td>{d}</td><td className="n">{v.n}</td><td className="n">{v.bad}</td><td className="n">{usd(v.cost)}</td></tr>)}</tbody></table></div> : <p className="note">Chưa có lượt gọi AI nào.</p>}
        {kinds.size > 0 && <p className="note">{[...kinds].sort((a, b) => b[1].cost - a[1].cost).map(([k, v]) => `${PURPOSE[k] ?? k}: ${v.n} lượt, ${usd(v.cost)}`).join("; ")}. Tính theo giá niêm yết, hoá đơn thật xem ở Claude Console.</p>}</section>
      {ai.some((r) => r.status === "loi") && <section className="card" aria-labelledby="q3"><h2 id="q3">Lỗi AI gần đây</h2><ul className="stack tight">{ai.filter((r) => r.status === "loi").slice(0, 15).map((r, i) => <li key={i} style={{ overflowWrap: "anywhere" }}><b>{PURPOSE[r.purpose] ?? r.purpose}</b>, {fmtTime(r.created_at)} <span className="note">{r.error}</span></li>)}</ul></section>}
      <section className="card" aria-labelledby="q4"><h2 id="q4">Góp ý của team</h2>
        {feedback.length ? <ul className="stack">{feedback.map((f) => <li key={f.id}><p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{f.body}</p><p className="note">{names.get(f.user_id)}, {fmtTime(f.created_at)}, trang {f.page}</p></li>)}</ul> : <p className="note">Chưa có góp ý nào.</p>}</section>
      <section className="card" aria-labelledby="q5"><h2 id="q5">Dữ liệu</h2>
        <p className="note">File CSV mở được bằng Excel và Google Sheets, gồm mọi việc của mọi dự án.</p>
        <div className="row"><a className="btn" href="/api/xuat-viec" download>Xuất toàn bộ việc</a></div>
        {archived.length > 0 && <p>Dự án lưu trữ: {archived.map((p, i) => <span key={p.id}>{i > 0 && ", "}<Link href={`/du-an/${p.id}/cai-dat`}>{p.name}</Link></span>)}</p>}</section>
    </div>
  );
}
