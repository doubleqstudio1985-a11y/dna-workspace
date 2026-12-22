"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createProject, createTask, updateTask } from "@/app/actions";
import { fromInput, toInput } from "@/lib/time";
import { CATEGORIES, PRIORITY, type Profile, type Task } from "@/lib/types";
import { useRun } from "./ui";

export function NewProject() {
  const ref = useRef<HTMLDialogElement>(null);
  const [run, busy] = useRun();
  const router = useRouter();
  return (
    <>
      <button className="nl" style={{ border: 0, cursor: "pointer", background: "none", textAlign: "left" }} onClick={() => ref.current?.showModal()}><span aria-hidden>+</span><span className="nm">Tạo dự án</span></button>
      <dialog ref={ref} aria-labelledby="np-h">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); run(() => createProject({ name: String(f.get("name")), client: String(f.get("client")), color: String(f.get("color")) }), "Đã tạo dự án", (r) => { ref.current?.close(); router.push(`/du-an/${r.id}/cai-dat`); }); }}>
          <h2 id="np-h">Tạo dự án</h2>
          <label className="f">Tên dự án<input className="in" name="name" required maxLength={200} /></label>
          <label className="f">Khách hàng<input className="in" name="client" maxLength={200} /></label>
          <label className="f">Màu<input className="in" type="color" name="color" defaultValue="#6610cf" /></label>
          <div className="row"><button className="btn pri" disabled={busy}>Tạo dự án</button><button type="button" className="btn" onClick={() => ref.current?.close()}>Đóng</button></div>
        </form>
      </dialog>
    </>
  );
}

export function PersonSelect({ people, id, label, onChange }: { people: Pick<Profile, "id" | "full_name">[]; id?: string | null; label?: string; onChange: (id: string | null) => void }) {
  return (
    <select className="in" value={id ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{label ? `${label} (chưa có tài khoản)` : "Chưa giao"}</option>
      {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
    </select>
  );
}

/** Thêm việc mới hoặc sửa việc có sẵn. Chỉ Lead thấy form này. */
export function TaskForm({ projectId, task, people, phases, onDone }: { projectId: string; task?: Task; people: Profile[]; phases: string[]; onDone: () => void }) {
  const [run, busy] = useRun();
  const [who, setWho] = useState<string | null>(task?.assignee_id ?? null);
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget), s = (k: string) => String(f.get(k) ?? "").trim();
      const v = {
        title: s("title"), due_at: fromInput(s("due")), priority: Number(s("priority")), category: s("category") as "", phase: s("phase"),
        assignee_id: who, assignee_label: who ? "" : task?.assignee_label ?? "", description: s("description"), next_step: s("next_step"), acceptance: s("acceptance"),
      };
      if (task) run(() => updateTask(task.id, v), "Đã lưu", onDone); else run(() => createTask(projectId, v), "Đã tạo việc", onDone);
    }}>
      <label className="f">Tên việc<input className="in" name="title" defaultValue={task?.title} required maxLength={300} /></label>
      <div className="g2">
        <label className="f">Phụ trách<PersonSelect people={people} id={who} label={task?.assignee_label} onChange={setWho} /></label>
        <label className="f">Hạn (giờ Việt Nam)<input className="in" type="datetime-local" name="due" defaultValue={toInput(task?.due_at ?? null)} /></label>
        <label className="f">Ưu tiên<select className="in" name="priority" defaultValue={task?.priority ?? 2}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="f">Hạng mục<select className="in" name="category" defaultValue={task?.category ?? ""}><option value="">Không chọn</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      <label className="f">Phase<input className="in" name="phase" defaultValue={task?.phase} list="phases" maxLength={200} /><datalist id="phases">{phases.map((p) => <option key={p} value={p} />)}</datalist></label>
      <label className="f">Mô tả<textarea className="in" name="description" defaultValue={task?.description} maxLength={5000} /></label>
      <label className="f">Bước tiếp theo<input className="in" name="next_step" defaultValue={task?.next_step} maxLength={1000} /></label>
      <label className="f">Tiêu chí nghiệm thu<textarea className="in" name="acceptance" defaultValue={task?.acceptance} maxLength={2000} /></label>
      <div className="row"><button className="btn pri" disabled={busy}>{task ? "Lưu" : "Tạo việc"}</button><button type="button" className="btn" onClick={onDone}>Đóng</button></div>
    </form>
  );
}
export function TaskFormButton({ children, className = "btn", ...p }: Omit<React.ComponentProps<typeof TaskForm>, "onDone"> & { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [n, setN] = useState(0);
  return (
    <>
      <button className={className} onClick={() => { setN(n + 1); ref.current?.showModal(); }}>{children}</button>
      <dialog ref={ref} aria-label={p.task ? "Sửa việc" : "Thêm việc"}>{n > 0 && <TaskForm key={n} {...p} onDone={() => ref.current?.close()} />}</dialog>
    </>
  );
}
