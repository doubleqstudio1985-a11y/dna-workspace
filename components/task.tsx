"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { approveTask, deleteTask, returnTask, reviewAgain, submitTask, updateTask } from "@/app/actions";
import type { Profile, Task } from "@/lib/types";
import { Rich } from "./bits";
import { TaskFormButton } from "./forms";
import { useRun } from "./ui";

/** Kết quả AI soát bài đang chạy thì hỏi lại thường xuyên hơn. */
function Watch() {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), 5000); return () => clearInterval(t); }, [router]);
  return null;
}

export function TaskActions({ task: t, meId, lead, people, phases }: { task: Task; meId: string; lead: boolean; people: Profile[]; phases: string[] }) {
  const [run, busy] = useRun();
  const router = useRouter();
  const [url, setUrl] = useState(""), [fb, setFb] = useState(""), [who, setWho] = useState("");
  const can = lead || t.assignee_id === meId, open = t.status !== "xong", checking = t.review_status === "dang_soat";
  return (
    <>
      <section className="card" aria-labelledby="h-bai">
        <h2 id="h-bai">Bài nộp</h2>
        {t.submission_url ? <p className="txt"><Rich text={t.submission_url} /></p> : <p className="note">Chưa có bài nộp.</p>}
        {can && open && (
          <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(() => submitTask(t.id, url), "Đã nộp, AI đang soát bài", () => setUrl("")); }}>
            <label className="f">{t.submission_url ? "Nộp bản mới" : "Link Google Docs, Slides hoặc Drive"}<input className="in" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/…" required /></label>
            <div className="row"><button className="btn pri" disabled={busy || !url.trim()}>Nộp bài</button></div>
          </form>
        )}
        {checking && <><Watch /><p className="note" role="status">AI đang soát bài theo playbook…</p></>}
        {t.review_status && !checking && <p className="err">AI chưa soát được: {t.review_status}</p>}
        {t.review && (
          <div className="stack">
            <div className="row" style={{ gap: 16 }}><span className="score">{t.review.score}</span><span className="stack tight"><b>{t.review.verdict}</b><span className="note">Điểm AI soát trên 100. Lead là người quyết định.</span></span></div>
            <p>{t.review.summary}</p>
            {t.review.issues.map((i, k) => <div key={k} className="issue"><span>“{i.quote}”</span><span className="note">{i.rule}</span><span><b>Đề xuất:</b> {i.fix}</span></div>)}
          </div>
        )}
        {t.submission_url && open && <div className="row"><button className="btn sm" disabled={busy} onClick={() => run(() => reviewAgain(t.id), "AI đang soát lại")}>{t.review || t.review_status ? "Soát lại" : "Nhờ AI soát"}</button></div>}
        {t.production_url && <p className="txt">File production: <Rich text={t.production_url} /></p>}
      </section>

      {lead && t.status === "cho_duyet" && (
        <section className="card" id="tra-sua" aria-labelledby="h-duyet">
          <h2 id="h-duyet">Duyệt bài</h2>
          <button className="btn pri" disabled={busy} onClick={() => run(() => approveTask(t.id), "Đã duyệt")}>Duyệt</button>
          <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(() => returnTask(t.id, fb), "Đã trả sửa", () => setFb("")); }}>
            <label className="f">Cần sửa gì<textarea className="in" value={fb} onChange={(e) => setFb(e.target.value)} maxLength={4000} /></label>
            <div className="row"><button className="btn" disabled={busy || !fb.trim()}>Trả sửa</button>
              {!!t.review?.issues.length && !fb && <button type="button" className="btn ghost" onClick={() => setFb(t.review!.issues.map((i) => `- “${i.quote}”: ${i.fix}`).join("\n").slice(0, 4000))}>Lấy góp ý từ AI</button>}</div>
          </form>
        </section>
      )}

      {can && open && (
        <section className="card" id="bi-chan" aria-labelledby="h-tt">
          <h2 id="h-tt">Cập nhật</h2>
          {t.status !== "dang_lam" && <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => updateTask(t.id, { status: "dang_lam" }), "Đã chuyển sang Đang làm")}>{t.status === "bi_chan" ? "Hết bị chặn, làm tiếp" : t.status === "cho_duyet" ? "Rút về làm tiếp" : "Đang làm"}</button></div>}
          {t.status !== "bi_chan" && (
            <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(() => updateTask(t.id, { status: "bi_chan", waiting_on: who }), "Đã ghi bị chặn. Việc này tạm rời danh sách cần làm.", () => setWho("")); }}>
              <label className="f">Bị chặn, đang chờ ai hoặc chờ gì<input className="in" value={who} onChange={(e) => setWho(e.target.value)} maxLength={200} placeholder="Ví dụ: khách duyệt key visual" /></label>
              <div className="row"><button className="btn" disabled={busy || !who.trim()}>Báo bị chặn</button></div>
            </form>
          )}
        </section>
      )}
      {lead && (
        <div className="row">
          <TaskFormButton projectId={t.project_id} task={t} people={people} phases={phases}>Sửa việc</TaskFormButton>
          {!open && <button className="btn" disabled={busy} onClick={() => run(() => updateTask(t.id, { status: "dang_lam" }), "Đã mở lại việc")}>Mở lại việc</button>}
          <button className="btn bad" disabled={busy} onClick={() => { if (confirm(`Xoá việc “${t.title}” và toàn bộ trao đổi trong việc này? Không khôi phục được.`)) run(() => deleteTask(t.id), "Đã xoá việc", () => router.push(`/du-an/${t.project_id}`)); }}>Xoá việc</button>
        </div>
      )}
    </>
  );
}
