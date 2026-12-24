"use client";
import { createBrowserClient } from "@supabase/ssr";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition } from "react";
import { markRead, sendFeedback, undo } from "@/app/actions";
import type { Result } from "@/lib/types";

type Toast = { id: number; text: string; bad?: boolean; undo?: string };
const Ctx = createContext<(t: Omit<Toast, "id">) => void>(() => {});

export function Toasts({ children }: { children: React.ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const n = useRef(0);
  const drop = (id: number) => setList((l) => l.filter((t) => t.id !== id));
  const add = useCallback((t: Omit<Toast, "id">) => {
    const id = ++n.current;
    setList((l) => [...l.slice(-2), { ...t, id }]);
    // Hoàn tác dùng được 1 phút nên nút cũng ở lại chừng đó.
    setTimeout(() => drop(id), t.undo ? 58_000 : t.bad ? 9000 : 4000);
  }, []);
  return (
    <Ctx value={add}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast ${t.bad ? "bad" : ""}`} role={t.bad ? "alert" : undefined}>
            <span style={{ flex: 1 }}>{t.text}</span>
            {t.undo && <button className="btn sm" onClick={async () => { drop(t.id); const r = await undo(t.undo!); add(r.ok ? { text: "Đã hoàn tác" } : { text: r.error, bad: true }); }}>Hoàn tác</button>}
            <button className="btn sm" aria-label="Đóng thông báo" onClick={() => drop(t.id)}>×</button>
          </div>
        ))}
      </div>
    </Ctx>
  );
}
export const useToast = () => useContext(Ctx);

/** Chạy một thao tác máy chủ, khoá nút trong lúc chờ và báo kết quả. */
export function useRun() {
  const toast = useToast();
  const [busy, start] = useTransition();
  const run = useCallback(<T extends object>(fn: () => Promise<Result<T>>, done?: string, then?: (r: T) => void) => start(async () => {
    try {
      const r = await fn();
      if (!r.ok) return toast({ text: r.error, bad: true });
      if (done) toast({ text: done, undo: r.undo });
      then?.(r);
    } catch { toast({ text: "Mất kết nối, kiểm tra mạng rồi thử lại.", bad: true }); }
  }), [toast]);
  return [run, busy] as const;
}

/** Tự cập nhật khi người khác hoặc AI thay đổi dữ liệu; có lịch dự phòng nếu mất realtime. */
export function Live() {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => router.refresh(), 400); };
    const db = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    const ch = db.channel("app");
    for (const table of ["messages", "tasks", "proposals", "notifications", "assistant_messages", "posts", "campaigns"]) ch.on("postgres_changes", { event: "*", schema: "public", table }, soon);
    // Realtime cần token của người dùng thì RLS mới cho nhận sự kiện.
    void db.auth.getSession().then(({ data }) => { if (data.session) { void db.realtime.setAuth(data.session.access_token); ch.subscribe(); } });
    const poll = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 30_000);
    const wake = () => { if (document.visibilityState === "visible") soon(); };
    document.addEventListener("visibilitychange", wake);
    return () => { clearTimeout(timer); clearInterval(poll); document.removeEventListener("visibilitychange", wake); void db.removeChannel(ch); };
  }, [router]);
  return null;
}

/** Đánh dấu đã đọc khi trang đang thật sự hiện trước mắt. */
export function MarkRead({ projectId, threadId, latest }: { projectId: string; threadId: string; latest: string }) {
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") void markRead(projectId, threadId).catch(() => {}); };
    go();
    document.addEventListener("visibilitychange", go);
    return () => document.removeEventListener("visibilitychange", go);
  }, [projectId, threadId, latest]);
  return null;
}

export function NavLink({ href, children, exact, style }: { href: string; children: React.ReactNode; exact?: boolean; style?: React.CSSProperties }) {
  const path = usePathname();
  const on = exact ? path === href : path === href || path.startsWith(href + "/");
  return <Link className="nl" href={href} aria-current={on ? "page" : undefined} style={style}>{children}</Link>;
}

export function ModeButton() {
  return (
    <button className="btn sm mode" onClick={() => {
      const next = document.documentElement.dataset.mode === "light" ? "dark" : "light";
      document.documentElement.dataset.mode = next;
      document.cookie = `mode=${next}; path=/; max-age=31536000; samesite=lax`;
    }}>Đổi nền sáng/tối</button>
  );
}

export function FeedbackButton() {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [run, busy] = useRun();
  const path = usePathname();
  return (
    <>
      <button className="btn sm" style={{ flex: "none" }} onClick={() => ref.current?.showModal()}>Góp ý</button>
      <dialog ref={ref} aria-labelledby="fb-h">
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => sendFeedback(path, text), "Đã gửi góp ý, cảm ơn bạn", () => { setText(""); ref.current?.close(); }); }}>
          <h2 id="fb-h">Góp ý</h2>
          <label className="f">Điều gì chưa ổn, hoặc bạn muốn có thêm gì?
            <textarea className="in" value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} required autoFocus /></label>
          <p className="note">Trang bạn đang xem được gửi kèm.</p>
          <div className="row"><button className="btn pri" disabled={busy}>Gửi góp ý</button><button type="button" className="btn" onClick={() => ref.current?.close()}>Đóng</button></div>
        </form>
      </dialog>
    </>
  );
}

export function CopyButton({ text, label = "Sao chép" }: { text: string; label?: string }) {
  const toast = useToast();
  return <button type="button" className="btn sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast({ text: "Đã sao chép" }), () => toast({ text: "Trình duyệt không cho sao chép", bad: true }))}>{label}</button>;
}
