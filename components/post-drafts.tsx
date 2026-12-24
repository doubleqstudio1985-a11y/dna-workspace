"use client";
import { useState } from "react";
import { applyPosts } from "@/app/bai-actions";
import { dismissProposal } from "@/app/actions";
import { fmtDue, fromInput, toInput } from "@/lib/time";
import { CHANNELS, POST_SOURCE, type DraftPost, type PostSource, type Profile, type Proposal } from "@/lib/types";
import { PersonSelect } from "./forms";
import { useRun } from "./ui";

/** Thẻ bài AI soạn trong chat: xem, sửa, bỏ bớt rồi mới tạo. */
export function PostDrafts({ p, people, lead, project }: { p: Proposal; people: Profile[]; lead: boolean; project?: string }) {
  const [list, setList] = useState(() => (p.payload.posts ?? []).map((x) => ({ ...x, on: true })));
  const [open, setOpen] = useState<number | null>(null);
  const [run, busy] = useRun();
  const set = (i: number, v: Partial<DraftPost & { on: boolean }>) => setList((l) => l.map((x, k) => (k === i ? { ...x, ...v } : x)));
  const picked = list.filter((x) => x.on);
  const bad = picked.some((x) => !x.title.trim() || !x.author_name.trim());
  return (
    <div className="tc">
      <span className="meta"><span className="pill">Bản nháp</span><span>Chưa có bài nào được tạo</span></span>
      <b className="t">{list.length} bài AI soạn sẵn{project && ` cho ${project}`}</b>
      {list.map((x, i) => (
        <div key={i} className={`d ${x.on ? "" : "off"}`}>
          <div className="top">
            <input type="checkbox" checked={x.on} onChange={(e) => set(i, { on: e.target.checked })} aria-label={`Chọn bài ${x.title}`} />
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
              <b>{x.title}</b><small>{x.author_name || "Chưa có tên page"}, {x.channel}, {people.find((u) => u.id === x.assignee_id)?.full_name ?? "chưa giao"}, {x.publish_at ? `đăng ${fmtDue(x.publish_at)}` : "chưa có giờ đăng"}</small>
            </button>
          </div>
          {x.caption && open !== i && <p style={{ whiteSpace: "pre-wrap", fontSize: 14 }}>{x.caption}</p>}
          {open === i && (
            <div className="stack">
              <label className="f">Tên bài<input className="in" value={x.title} maxLength={300} onChange={(e) => set(i, { title: e.target.value })} /></label>
              <label className="f">Caption<textarea className="in" value={x.caption} maxLength={20000} onChange={(e) => set(i, { caption: e.target.value })} /></label>
              <div className="g2">
                <label className="f">Nguồn<select className="in" value={x.source} onChange={(e) => set(i, { source: e.target.value as PostSource, needs_client: e.target.value !== "dna" })}>{Object.entries(POST_SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label className="f">Tên page hoặc KOL<input className="in" value={x.author_name} maxLength={200} onChange={(e) => set(i, { author_name: e.target.value })} /></label>
                <label className="f">Kênh<select className="in" value={x.channel} onChange={(e) => set(i, { channel: e.target.value })}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label className="f">Giờ đăng<input className="in" type="datetime-local" value={toInput(x.publish_at)} onChange={(e) => set(i, { publish_at: fromInput(e.target.value) })} /></label>
                {lead && <label className="f">Người viết<PersonSelect people={people} id={x.assignee_id} onChange={(id) => set(i, { assignee_id: id })} /></label>}
              </div>
              <label className="chk"><input type="checkbox" checked={x.needs_client} onChange={(e) => set(i, { needs_client: e.target.checked })} />Cần khách duyệt</label>
            </div>
          )}
        </div>
      ))}
      {bad && <p className="err">Bấm vào bài để điền tên bài và tên page.</p>}
      <div className="row">
        <button className="btn pri" disabled={busy || !picked.length || bad} onClick={() => run(() => applyPosts(p.id, picked.map(({ on: _on, ...x }) => { void _on; return x; })), `Đã tạo ${picked.length} bài`)}>{busy ? "Đang tạo…" : `Tạo ${picked.length} bài`}</button>
        <button className="btn" disabled={busy} onClick={() => run(() => dismissProposal(p.id), "Đã bỏ qua thẻ")}>Bỏ qua</button>
      </div>
    </div>
  );
}
