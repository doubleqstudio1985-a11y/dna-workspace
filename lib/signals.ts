// Tính tín hiệu của từng việc bằng luật cố định, không gọi AI nên không tốn tiền.
import { fmtDue, nextWorkday, workingHours } from "./time";
import type { NoticeItem, Post, Task } from "./types";

export const SIGNALS = {
  bai_gap: "Bài sắp đăng chưa duyệt",
  bai_qua_gio: "Bài quá giờ đăng",
  tre_han: "Trễ hạn",
  sap_han: "Sắp hết hạn",
  cho_duyet_lau: "Chờ duyệt lâu",
  bi_chan_lau: "Bị chặn quá lâu",
  dung_yen: "Đứng yên",
  qua_tai: "Quá tải",
  nhac_ten: "Nhắc tên chưa đọc",
} as const;
export type SignalCode = keyof typeof SIGNALS;
const RANK = Object.keys(SIGNALS);

/** Ngưỡng mặc định; mỗi dự án chỉnh được trong cài đặt dự án. */
export const DEFAULTS = {
  sap_han_gio: 24,
  bai_gap_gio: 24,
  cho_duyet_gio: 4,
  dung_yen_gio: 48,
  bi_chan_ngay: 2,
  qua_tai_viec: 5,
  nhac_ten_gio: 2,
};
export type Thresholds = typeof DEFAULTS;

export type SigTask = Pick<Task, "id" | "project_id" | "title" | "status" | "due_at" | "assignee_id"
  | "waiting_on" | "blocked_at" | "submitted_at" | "updated_at"> & { last_comment_at?: string | null };

export type SigPost = Pick<Post, "id" | "title" | "author_name" | "status" | "publish_at" | "hold_reason" | "assignee_id" | "created_by">;
export interface SigProject {
  posts?: SigPost[];
  id: string; name: string; settings?: Partial<Thresholds>;
  leads: string[]; names: Record<string, string>; tasks: SigTask[];
  unreadMentions: { user_id: string; message_id: string; task_id: string | null; body: string; created_at: string }[];
}
export interface Signal extends NoticeItem { user_id: string; signal: SignalCode }

const H = 3600_000;

export function computeSignals(p: SigProject, now: Date): Signal[] {
  const t = { ...DEFAULTS, ...p.settings };
  const out: Signal[] = [];
  const add = (users: (string | null)[], signal: SignalCode, subject: string, rest: Omit<NoticeItem, "signal" | "subject" | "project_id">) => {
    for (const u of new Set(users)) if (u) out.push({ user_id: u, signal, subject, project_id: p.id, ...rest });
  };

  for (const x of p.tasks) {
    if (x.status === "xong") continue;
    const item = { task_id: x.id, title: x.title };
    const subject = `viec:${x.id}`;
    const pic = x.assignee_id ? [x.assignee_id] : p.leads;
    // Việc chờ duyệt và bị chặn không còn nằm ở tay PIC.
    const withPic = !["cho_duyet", "bi_chan"].includes(x.status);
    const due = x.due_at ? +new Date(x.due_at) : null;
    const touched = Math.max(+new Date(x.updated_at), x.last_comment_at ? +new Date(x.last_comment_at) : 0);

    if (due !== null && due < +now) {
      add(withPic ? [...pic, ...p.leads] : p.leads, "tre_han", subject, {
        ...item, detail: `Hạn ${fmtDue(x.due_at, now)}, chưa xong`, suggest_due: nextWorkday(now).toISOString(),
      });
    } else if (due !== null && withPic && due - +now <= t.sap_han_gio * H) {
      add(pic, "sap_han", subject, { ...item, detail: `Hạn ${fmtDue(x.due_at, now)}, chưa nộp` });
    }
    if (x.status === "cho_duyet" && x.submitted_at) {
      const h = workingHours(new Date(x.submitted_at), now);
      if (h > t.cho_duyet_gio) add(p.leads, "cho_duyet_lau", subject, { ...item, detail: `Chờ duyệt ${Math.floor(h)} giờ làm việc` });
    }
    if (x.status === "bi_chan" && x.blocked_at) {
      const days = (+now - +new Date(x.blocked_at)) / (24 * H);
      if (days > t.bi_chan_ngay) add(p.leads, "bi_chan_lau", subject, { ...item, detail: `Chờ ${x.waiting_on} đã ${Math.floor(days)} ngày` });
    }
    // Việc chưa bắt đầu và còn xa hạn thì đứng yên là bình thường, không nhắc.
    const shouldMove = x.status === "dang_lam" || x.status === "can_sua"
      || (x.status === "chua_bat_dau" && due !== null && due - +now <= 72 * H);
    if (shouldMove && +now - touched > t.dung_yen_gio * H) {
      add(pic, "dung_yen", subject, { ...item, detail: "Lâu chưa cập nhật: còn làm, bị chặn, hay bỏ?" });
    }
  }

  for (const x of p.posts ?? []) {
    if (!x.publish_at || x.hold_reason || x.status === "da_dang") continue;
    const at = +new Date(x.publish_at), item = { post_id: x.id, title: x.title }, when = `${x.author_name}, đăng ${fmtDue(x.publish_at, now)}`;
    const own = x.assignee_id ?? x.created_by, pic = own && p.names[own] ? [own] : p.leads;
    if (x.status === "da_duyet") {
      // Cho nửa giờ để người đăng kịp đánh dấu.
      if (at < +now - H / 2) add(pic, "bai_qua_gio", `bai:${x.id}`, { ...item, detail: `${when}, chưa đánh dấu đã đăng` });
    } else if (at - +now <= t.bai_gap_gio * H) {
      const at_lead = x.status === "cho_duyet" || x.status === "cho_khach";
      add(at_lead ? p.leads : at < +now ? [...pic, ...p.leads] : pic, "bai_gap", `bai:${x.id}`, {
        ...item, detail: `${when}, ${{ nhap: "còn là bản nháp", can_sua: "đang chờ sửa", cho_duyet: "chờ bạn duyệt", cho_khach: "khách chưa duyệt" }[x.status]}` });
    }
  }

  const load = new Map<string, number>();
  for (const x of p.tasks) {
    if (!x.assignee_id || !x.due_at || ["xong", "cho_duyet", "bi_chan"].includes(x.status)) continue;
    if (+new Date(x.due_at) - +now <= 48 * H) load.set(x.assignee_id, (load.get(x.assignee_id) ?? 0) + 1);
  }
  for (const [uid, n] of load) {
    if (n < t.qua_tai_viec) continue;
    const free = Object.keys(p.names).filter((u) => u !== uid)
      .sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))[0];
    add(p.leads, "qua_tai", `qua_tai:${p.id}:${uid}`, {
      title: `${p.names[uid] ?? "Một người"} có ${n} việc hạn trong 2 ngày`,
      detail: free ? `${p.names[free]} đang nhẹ việc nhất (${load.get(free) ?? 0} việc)` : "Nên giãn hạn một số việc",
    });
  }

  for (const m of p.unreadMentions) {
    if (+now - +new Date(m.created_at) > t.nhac_ten_gio * H) {
      add([m.user_id], "nhac_ten", `tin:${m.message_id}`, {
        task_id: m.task_id ?? undefined, title: `Bạn được nhắc trong ${p.name}`, detail: m.body.slice(0, 200),
      });
    }
  }
  return out;
}

/**
 * Mỗi người mỗi đối tượng (việc, tin nhắn...) chỉ giữ một tín hiệu quan trọng nhất,
 * bỏ loại người đó đã tắt và những gì đã nhắc trong ngày.
 */
export function pickSignals(all: Signal[], opts: {
  muted: Record<string, string[]>; alreadySent: Set<string>;
}): Signal[] {
  const best = new Map<string, Signal>();
  for (const s of [...all].sort((a, b) => RANK.indexOf(a.signal) - RANK.indexOf(b.signal))) {
    const key = `${s.user_id}|${s.subject}`;
    if (opts.muted[s.user_id]?.includes(s.signal) || opts.alreadySent.has(key) || best.has(key)) continue;
    best.set(key, s);
  }
  return [...best.values()];
}
