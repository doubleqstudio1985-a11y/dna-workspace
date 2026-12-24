"use client";
import Link from "next/link";
import { useState } from "react";
import { applyProposal, dismissProposal } from "@/app/actions";
import { fmtDue, fromInput, toInput } from "@/lib/time";
import { CATEGORIES, changeNeedsLead, PRIORITY, STATUS, type DraftTask, type Profile, type Proposal, type Task } from "@/lib/types";
import { PersonSelect } from "./forms";
import { PostDrafts } from "./post-drafts";
import { useRun } from "./ui";

interface P { p: Proposal; task?: Task; people: Profile[]; meId: string; lead: boolean; project?: string }
const DONE = { da_lam: "Đã thực hiện", bo_qua: "Đã bỏ qua", hoan_tac: "Đã hoàn tác" } as const;

export function ProposalCard(props: P) {
  const { p } = props;
  if (p.kind === "tao_du_an") return <ProjectCard {...props} />;
  if (p.kind === "tao_bai" && p.status === "cho") return <PostDrafts {...props} />;
  if (p.status !== "cho") {
    const t = p.payload;
    return <div className="tc"><span className="meta"><span className={`pill ${p.status === "da_lam" ? "good" : ""}`}>{DONE[p.status]}</span><span>{p.kind === "tao_bai" ? `Thẻ ${t.posts?.length ?? 0} bài AI soạn` : p.kind === "tao_viec" ? `Thẻ ${t.tasks?.length ?? 0} việc AI soạn` : t.title}</span></span></div>;
  }
  return p.kind === "tao_viec" ? <Drafts {...props} /> : <Change {...props} />;
}

function Buttons({ p, ok, label, busyLabel, run, busy, disabled, payload }: { p: Proposal; ok: string; label: string; busyLabel?: string; run: ReturnType<typeof useRun>[0]; busy: boolean; disabled?: boolean; payload?: { tasks: DraftTask[] } | { name: string; client: string } }) {
  return (
    <div className="row">
      <button className="btn pri" disabled={busy || disabled} onClick={() => run(() => applyProposal(p.id, payload), ok)}>{busy && busyLabel ? busyLabel : label}</button>
      <button className="btn" disabled={busy} onClick={() => run(() => dismissProposal(p.id), "Đã bỏ qua thẻ")}>Bỏ qua</button>
    </div>
  );
}

function ProjectCard({ p }: P) {
  const [run, busy] = useRun();
  const [name, setName] = useState(p.payload.name ?? ""), [client, setClient] = useState(p.payload.client ?? "");
  if (p.status !== "cho") return <div className="tc"><span className="meta"><span className={`pill ${p.status === "da_lam" ? "good" : ""}`}>{p.status === "da_lam" ? "Đã tạo dự án" : DONE[p.status]}</span>{p.status === "da_lam" ? <Link href={`/du-an/${p.id}`}>Mở dự án</Link> : <span>{name}</span>}</span></div>;
  return (
    <div className="tc">
      <span className="meta"><span className="pill">Bản nháp</span><span>Chưa có dự án nào được tạo</span></span>
      <div className="g2">
        <label className="f">Tên dự án<input className="in" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></label>
        <label className="f">Khách hàng<input className="in" value={client} maxLength={200} onChange={(e) => setClient(e.target.value)} /></label>
      </div>
      <Buttons p={p} run={run} busy={busy} disabled={!name.trim()} label="Tạo dự án" busyLabel="Đang tạo…" ok="Đã tạo dự án" payload={{ name, client }} />
    </div>
  );
}

function Change({ p, task, people, meId, lead, project }: P) {
  const [run, busy] = useRun();
  const c = p.payload.changes ?? {};
  const name = (id: string | null | undefined, label?: string) => people.find((x) => x.id === id)?.full_name ?? (label || "Chưa giao");
  const lines: [string, string, string?][] = [];
  if (c.status) lines.push(["Trạng thái", STATUS[c.status], task && STATUS[task.status]]);
  if (c.waiting_on) lines.push(["Đang chờ", c.waiting_on]);
  if (c.due_at) lines.push(["Hạn", fmtDue(c.due_at), task && fmtDue(task.due_at)]);
  if ("assignee_id" in c) lines.push(["Phụ trách", name(c.assignee_id, c.assignee_label), task && name(task.assignee_id, task.assignee_label)]);
  if (c.submission_url) lines.push(["Bài nộp", c.submission_url]);
  if (c.feedback) lines.push(["Góp ý", c.feedback]);
  const leadOnly = p.kind !== "sua_viec" || changeNeedsLead(c, task?.assignee_id, meId);
  const can = lead || !leadOnly;
  const head = p.kind === "them_nguoi" ? `Thêm ${p.payload.title} vào dự án` : p.kind === "production" ? `Tạo file production: ${p.payload.title}` : p.payload.title;
  return (
    <div className="tc">
      <span className="meta"><span className="pill">AI đề xuất</span>{project && <span>{project}</span>}</span>
      <b className="t">{p.payload.task_id && task ? <Link href={`/viec/${task.id}`}>{head}</Link> : head}</b>
      {lines.length > 0 && <ul className="stack tight">{lines.map(([k, v, old]) => <li key={k} style={{ overflowWrap: "anywhere" }}><span className="note">{k}: </span>{old && old !== v && <><s className="note">{old}</s> → </>}<b>{v}</b></li>)}</ul>}
      {p.kind === "production" && <p className="note">AI đọc bài đã duyệt, làm bước production và lưu Google Docs vào thư mục Drive của dự án. Mất khoảng một phút.</p>}
      {can ? <Buttons p={p} run={run} busy={busy} busyLabel={p.kind === "production" ? "Đang làm file…" : undefined} label={p.kind === "production" ? "Tạo file" : p.kind === "them_nguoi" ? "Thêm vào dự án" : "Xác nhận"} ok={p.kind === "production" ? "Đã lưu file vào Drive" : "Đã cập nhật"} />
        : <span className="note">Chờ Lead dự án xác nhận.</span>}
    </div>
  );
}

function Drafts({ p, people, lead, project }: P) {
  const [list, setList] = useState(() => (p.payload.tasks ?? []).map((t) => ({ ...t, on: true })));
  const [open, setOpen] = useState<number | null>(null);
  const phases = [...new Set(list.map((t) => t.phase ?? ""))];
  const [shut, setShut] = useState<Set<string>>(() => new Set(list.length > 12 ? phases.slice(1) : []));
  const [run, busy] = useRun();
  const set = (i: number, v: Partial<(typeof list)[number]>) => setList((l) => l.map((t, k) => (k === i ? { ...t, ...v } : t)));
  const picked = list.filter((t) => t.on);
  const row = (t: (typeof list)[number], i: number) => (
    <div key={i} className={`d ${t.on ? "" : "off"}`}>
      <div className="top">
        {lead && <input type="checkbox" checked={t.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label={`Chọn việc ${t.title}`} />}
        <button type="button" aria-expanded={open === i} disabled={!lead} onClick={() => setOpen(open === i ? null : i)}>
          <b>{t.title}</b><small>{people.find((x) => x.id === t.assignee_id)?.full_name ?? (t.assignee_label ? `${t.assignee_label} (chọn người)` : "Chưa giao")}, {fmtDue(t.due_at ?? null)}{t.priority === 1 ? ", gấp" : ""}</small>
        </button>
      </div>
      {open === i && (
        <div className="stack">
          <label className="f">Tên việc<input className="in" value={t.title} maxLength={300} onChange={(e) => set(i, { title: e.target.value })} /></label>
          <div className="g2">
            <label className="f">Phụ trách<PersonSelect people={people} id={t.assignee_id} label={t.assignee_label} onChange={(id) => set(i, { assignee_id: id })} /></label>
            <label className="f">Hạn<input className="in" type="datetime-local" value={toInput(t.due_at ?? null)} onChange={(e) => set(i, { due_at: fromInput(e.target.value) })} /></label>
            <label className="f">Ưu tiên<select className="in" value={t.priority ?? 2} onChange={(e) => set(i, { priority: Number(e.target.value) })}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="f">Hạng mục<select className="in" value={t.category ?? ""} onChange={(e) => set(i, { category: e.target.value })}><option value="">Không chọn</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          {t.acceptance && <p className="note">Nghiệm thu: {t.acceptance}</p>}
        </div>
      )}
    </div>
  );
  return (
    <div className="tc">
      <span className="meta"><span className="pill">Bản nháp</span><span>Chưa có việc nào được tạo</span></span>
      <b className="t">{list.length} việc AI soạn sẵn{project && ` cho ${project}`}</b>
      {phases.length > 1 || phases[0] ? phases.map((ph) => {
        const inPhase = list.map((t, i) => [t, i] as const).filter(([t]) => (t.phase ?? "") === ph), closed = shut.has(ph);
        return (
          <div key={ph} className="phase">
            <button type="button" aria-expanded={!closed} onClick={() => setShut((s) => { const n = new Set(s); if (closed) n.delete(ph); else n.add(ph); return n; })}>
              <span aria-hidden>{closed ? "▸" : "▾"}</span><span style={{ flex: 1 }}>{ph || "Chưa chia phase"}</span><span className="note">{inPhase.length} việc</span></button>
            {!closed && inPhase.map(([t, i]) => row(t, i))}
          </div>
        );
      }) : list.map(row)}
      {lead ? <Buttons p={p} run={run} busy={busy} disabled={!picked.length || picked.some((t) => !t.title.trim())} label={`Tạo ${picked.length} việc`} busyLabel="Đang tạo…" ok={`Đã tạo ${picked.length} việc`}
        payload={{ tasks: picked.map(({ on: _on, ...t }) => { void _on; return { ...t, assignee_label: t.assignee_id ? "" : t.assignee_label ?? "" }; }) }} />
        : <span className="note">Chờ Lead dự án bấm tạo.</span>}
    </div>
  );
}
