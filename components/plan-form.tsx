"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DriveButton, type Picked } from "./drive";
import { useToast } from "./ui";

const MAX = 4 * 1024 * 1024;

/** Có projectId: dùng trong trang dự án. Có projects: dùng trong chat riêng, người gửi chọn dự án. */
export function PlanForm({ projectId, projects, drive, onDone }: { projectId?: string; projects?: { id: string; name: string }[]; drive: boolean; onDone?: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [docs, setDocs] = useState<Picked[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter(), toast = useToast();
  const size = files.reduce((s, f) => s + f.size, 0);
  const tooBig = size > MAX;
  const more = (
    <>
      {drive ? <div className="row"><DriveButton multi onPick={(p) => setDocs((d) => [...d, ...p.filter((x) => !d.some((y) => y.id === x.id))].slice(0, 4))}>Chọn từ Drive</DriveButton>
        {docs.map((d) => <button key={d.id} type="button" className="btn sm ghost" aria-label={`Bỏ ${d.name}`} onClick={() => setDocs(docs.filter((x) => x.id !== d.id))}>{d.name} ×</button>)}</div>
        : <p className="note">Muốn dùng file trên Drive thì <a href="/api/google/connect">kết nối Google Drive</a> trước.</p>}
      <label className="f">Hoặc dán link Google Docs, Slides, Drive (mỗi dòng một link)<textarea className="in" name="links" placeholder="https://docs.google.com/…" /></label>
      <div className="g2"><label className="f">Ngày launch hoặc nghiệm thu<input className="in" type="date" name="launch" /></label></div>
    </>
  );
  return (
    <form className="card" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      f.delete("pick"); if (projectId) f.set("projectId", projectId); else f.set("priv", "1");
      f.set("links", [String(f.get("links")), ...docs.map((d) => d.url)].join("\n"));
      for (const x of files) f.append("files", x);
      setBusy(true); setError("");
      try {
        const r = await fetch("/api/plan", { method: "POST", body: f });
        const j = await r.json().catch(() => ({ error: "Có lỗi khi xử lý, thử lại sau." }));
        if (!r.ok) throw new Error(j.error);
        toast({ text: `AI soạn ${j.count} việc. Xem lại rồi bấm Tạo.` });
        if (projectId) router.push(`/du-an/${projectId}`); else { router.refresh(); onDone?.(); }
      } catch (err) { setError(err instanceof TypeError ? "Mất mạng, chưa gửi được tài liệu." : (err as Error).message); setBusy(false); }
    }}>
      {projects && <label className="f">Lên việc cho dự án<select className="in" name="projectId" required defaultValue={projects.length === 1 ? projects[0].id : ""}><option value="" disabled>Chọn dự án</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <label className="f">Tải file lên (PDF, Word, PowerPoint, Excel, chữ)<input className="in" type="file" name="pick" multiple accept=".pdf,.docx,.pptx,.xlsx,.txt,.md,.csv" onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 4))} /></label>
      {tooBig && <p className="err">Tổng {(size / 1048576).toFixed(1)} MB, giới hạn tải lên là 4 MB. Đưa file lên Drive rồi chọn từ Drive.</p>}
      {!projects && more}
      <label className="f">Ghi chú cho AI<textarea className="in" name="note" rows={2} style={projects && { minHeight: 0 }} maxLength={2000} placeholder="Ví dụ: bỏ phần media, giao hết content cho Duyên" /></label>
      {projects && <details><summary className="btn sm">Dùng file trên Drive, thêm ngày launch</summary><div className="stack" style={{ marginTop: 12 }}>{more}</div></details>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="row"><button className="btn pri" disabled={busy || tooBig}>{busy ? "AI đang đọc tài liệu…" : "Lên kế hoạch"}</button>{onDone && !busy && <button type="button" className="btn" onClick={onDone}>Đóng</button>}{busy && <span className="note" role="status">Thường mất 1 đến 2 phút, đừng đóng trang.</span>}</div>
    </form>
  );
}
