"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createPost, deleteCampaign, saveCampaign, updatePost } from "@/app/bai-actions";
import { fromInput, toInput } from "@/lib/time";
import { CHANNELS, POST_SOURCE, type Campaign, type Post, type PostSource, type Profile } from "@/lib/types";
import { PersonSelect } from "./forms";
import { useRun, useToast } from "./ui";

/** Thu nhỏ còn tối đa 1600px để tải nhanh và không vượt giới hạn 4 MB. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error(`Không mở được ${file.name}. Dùng ảnh JPG, PNG hoặc WebP; video thì dán link.`); });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Không xử lý được ảnh."))), "image/jpeg", .86));
}
/** Tải từng ảnh một để giữ đúng thứ tự. Trả về câu báo lỗi, rỗng là xong. */
async function upload(postId: string, files: File[]): Promise<string> {
  for (const f of files) {
    try {
      const form = new FormData();
      form.set("anh", await shrink(f), "anh.jpg");
      const r = await fetch(`/api/bai/${postId}/anh`, { method: "POST", body: form });
      if (!r.ok) return (await r.json().catch(() => null))?.error ?? "Chưa tải được ảnh, thử lại.";
    } catch (e) { return e instanceof TypeError ? "Mất mạng khi tải ảnh, thử lại." : (e as Error).message; }
  }
  return "";
}

export function AddImages({ postId, left }: { postId: string; left: number }) {
  const [busy, setBusy] = useState(false), toast = useToast(), router = useRouter(), ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={async (e) => {
        const files = [...e.target.files ?? []];
        e.target.value = "";
        if (files.length > left) return toast({ text: `Chỉ thêm được ${left} ảnh nữa.`, bad: true });
        setBusy(true);
        const err = await upload(postId, files);
        setBusy(false);
        if (err) toast({ text: err, bad: true });
        router.refresh();
      }} />
      <button type="button" className="btn sm" disabled={busy || left <= 0} onClick={() => ref.current?.click()}>{busy ? "Đang tải ảnh…" : "Thêm ảnh"}</button>
    </>
  );
}

export function CampaignButton({ projectId, campaign: c, className = "btn sm", children, onSaved }: { projectId: string; campaign?: Campaign; className?: string; children: React.ReactNode; onSaved?: (id: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null), [run, busy] = useRun(), router = useRouter(), [open, setOpen] = useState(false);
  useEffect(() => { if (open) ref.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{children}</button>
      {/* Đặt ngoài cây trang vì nút này có thể nằm trong một form khác. */}
      {open && createPortal(<dialog ref={ref} onClose={() => setOpen(false)} aria-label={c ? "Sửa campaign" : "Tạo campaign"} style={{ width: "min(620px, 94vw)" }}>
        <form className="stack" onSubmit={(e) => {
          e.preventDefault(); e.stopPropagation();
          const f = new FormData(e.currentTarget), v = (k: string) => String(f.get(k) ?? "");
          run(() => saveCampaign(projectId, c?.id ?? null, { name: v("name"), brief: v("brief"), start_on: v("s") || null, end_on: v("e") || null }), c ? "Đã lưu campaign" : "Đã tạo campaign", (r) => { ref.current?.close(); onSaved?.(r.id); });
        }}>
          <h2>{c ? "Sửa campaign" : "Tạo campaign"}</h2>
          <label className="f">Tên campaign<input className="in" name="name" required maxLength={200} defaultValue={c?.name} /></label>
          <div className="g2"><label className="f">Bắt đầu<input className="in" type="date" name="s" defaultValue={c?.start_on ?? ""} /></label><label className="f">Kết thúc<input className="in" type="date" name="e" defaultValue={c?.end_on ?? ""} /></label></div>
          <label className="f">Brief để AI soát bài<textarea className="in" name="brief" style={{ minHeight: 180 }} maxLength={20000} defaultValue={c?.brief} placeholder={"Thông điệp chính\nGiọng điệu\nHashtag bắt buộc\nNhững điều không được nói"} /></label>
          <div className="row"><button className="btn pri" disabled={busy}>{c ? "Lưu" : "Tạo campaign"}</button><button type="button" className="btn" onClick={() => ref.current?.close()}>Đóng</button>
            {c && <button type="button" className="btn bad" disabled={busy} onClick={() => { if (confirm(`Xoá campaign “${c.name}”? Các bài vẫn còn, chỉ không thuộc campaign nào.`)) run(() => deleteCampaign(c.id), "Đã xoá campaign", () => { ref.current?.close(); router.replace(`/lich-dang?du_an=${projectId}`); }); }}>Xoá</button>}</div>
        </form>
      </dialog>, document.body)}
    </>
  );
}

export interface FormProject { id: string; name: string; client: string; lead: boolean; people: Pick<Profile, "id" | "full_name">[]; campaigns: Campaign[]; pages: Partial<Record<PostSource, string[]>> }

export function PostForm({ projects, post, meId, start }: { projects: FormProject[]; post?: Post; meId: string; start?: { project?: string; campaign?: string; day?: string } }) {
  const router = useRouter(), toast = useToast(), [run, busy] = useRun();
  const [pid, setPid] = useState(post?.project_id ?? start?.project ?? projects[0].id);
  const [v, setV] = useState(() => ({
    source: post?.source ?? ("dna" as PostSource), author_name: post?.author_name ?? "DNA", channel: post?.channel ?? "Facebook", title: post?.title ?? "",
    caption: post?.caption ?? "", link_url: post?.link_url ?? "", needs_client: post?.needs_client ?? false, publish_at: post ? toInput(post.publish_at) : start?.day ? `${start.day}T17:00` : "",
    assignee_id: post ? post.assignee_id : meId as string | null, campaign_id: post?.campaign_id ?? start?.campaign ?? null,
  }));
  const [files, setFiles] = useState<File[]>([]), [sending, setSending] = useState(false);
  const thumbs = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  const p = projects.find((x) => x.id === pid)!;
  const set = (x: Partial<typeof v>) => setV((o) => ({ ...o, ...x }));
  const source = (s: PostSource) => set({ source: s, needs_client: s !== "dna", author_name: s === "dna" ? "DNA" : p.pages[s]?.[0] ?? (s === "khach" ? p.client : "") });
  const save = () => {
    const f = { ...v, publish_at: v.publish_at ? fromInput(v.publish_at) : null, link_url: v.link_url.trim() || null, assignee_id: p.people.some((u) => u.id === v.assignee_id) ? v.assignee_id : null };
    if (post) return run(() => updatePost(post.id, f, post.content_at), "Đã lưu bài", () => router.push(`/bai/${post.id}`));
    run(() => createPost(pid, f), undefined, async (r) => {
      setSending(true);
      const err = await upload(r.id, files);
      toast(err ? { text: `Đã lưu bài nhưng thiếu ảnh. ${err}`, bad: true } : { text: "Đã lưu bản nháp" });
      router.push(`/bai/${r.id}`);
    });
  };
  const wait = busy || sending;
  return (
    <form className="stack" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <section className="card">
        <div className="seg" role="group" aria-label="Nguồn bài">{(Object.keys(POST_SOURCE) as PostSource[]).map((s) => <button key={s} type="button" aria-pressed={v.source === s} onClick={() => source(s)}>{POST_SOURCE[s]}</button>)}</div>
        <div className="g2">
          {!post && <label className="f">Dự án<select className="in" value={pid} onChange={(e) => { setPid(e.target.value); set({ campaign_id: null }); }}>{projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
          <label className="f">{v.source === "doi_tac" ? "Tên KOL hoặc đối tác" : "Tên page"}<input className="in" list="pages" required maxLength={200} value={v.author_name} onChange={(e) => set({ author_name: e.target.value })} /></label>
          <datalist id="pages">{p.pages[v.source]?.map((n) => <option key={n} value={n} />)}</datalist>
          <label className="f">Kênh<select className="in" value={v.channel} onChange={(e) => set({ channel: e.target.value })}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="f">Campaign<select className="in" value={v.campaign_id ?? ""} onChange={(e) => set({ campaign_id: e.target.value || null })}><option value="">Không thuộc campaign</option>{p.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        </div>
        {p.lead && <div className="row"><CampaignButton key={pid} projectId={pid} onSaved={(id) => set({ campaign_id: id })}>Tạo campaign mới</CampaignButton></div>}
      </section>
      <section className="card">
        <label className="f">Tên bài, chỉ team thấy<input className="in" required maxLength={300} value={v.title} onChange={(e) => set({ title: e.target.value })} placeholder="Ví dụ: Mở hộp quà Tết" /></label>
        <label className="f">Caption<textarea className="in" style={{ minHeight: 200 }} maxLength={20000} value={v.caption} onChange={(e) => set({ caption: e.target.value })} /></label>
        {!post && <div className="stack tight"><label className="f">Hình, tối đa 10 ảnh<input className="in" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => { const l = [...e.target.files ?? []]; if (l.length > 10) toast({ text: "Mỗi bài tối đa 10 ảnh, mình lấy 10 ảnh đầu.", bad: true }); setFiles(l.slice(0, 10)); }} /></label>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {thumbs.length > 0 && <div className="thumbs">{thumbs.map((u, i) => <img key={u} src={u} alt={`Ảnh ${i + 1}: ${files[i].name}`} />)}</div>}</div>}
        <label className="f">Link video hoặc file thiết kế<input className="in" type="url" value={v.link_url} onChange={(e) => set({ link_url: e.target.value })} placeholder="https://" /></label>
      </section>
      <section className="card">
        <div className="g2">
          <label className="f">Giờ đăng<input className="in" type="datetime-local" value={v.publish_at} onChange={(e) => set({ publish_at: e.target.value })} /></label>
          {p.lead && <label className="f">Người phụ trách<PersonSelect people={p.people as Profile[]} id={v.assignee_id} onChange={(id) => set({ assignee_id: id })} /></label>}
        </div>
        <label className="chk"><input type="checkbox" checked={v.needs_client} onChange={(e) => set({ needs_client: e.target.checked })} />Cần khách duyệt trước khi đăng</label>
        {post && ["cho_khach", "da_duyet"].includes(post.status) && <p className="note">Bài đã duyệt. Đổi nội dung thì bài sẽ quay về chờ duyệt.</p>}
      </section>
      <div className="row"><button className="btn pri" disabled={wait}>{sending ? "Đang tải ảnh…" : busy ? "Đang lưu…" : post ? "Lưu bài" : "Lưu bản nháp"}</button><Link className="btn" href={post ? `/bai/${post.id}` : "/lich-dang"}>Huỷ</Link></div>
    </form>
  );
}
