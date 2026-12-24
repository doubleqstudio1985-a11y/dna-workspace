import "server-only";
import * as webpush from "web-push";
import { siteUrl } from "./env";
import { serviceDb } from "./supabase";
import type { NoticeItem } from "./types";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const itemLink = (i: NoticeItem) => (i.post_id ? `/bai/${i.post_id}` : i.task_id ? `/viec/${i.task_id}` : `/du-an/${i.project_id}`);

export function emailHtml(n: { title: string; body: string; items: NoticeItem[] }): string {
  const base = siteUrl();
  return `<div style="font:15px/1.5 Inter,Arial,sans-serif;color:#111113;max-width:560px">
<h1 style="font-size:20px;margin:0 0 8px">${esc(n.title)}</h1>
${n.body ? `<p style="margin:0 0 12px;white-space:pre-line">${esc(n.body)}</p>` : ""}
${n.items.map((i) => `<p style="margin:0 0 8px;padding:10px 14px;background:#f2f2ef;border-radius:12px"><a href="${base}${itemLink(i)}" style="color:#6610cf;font-weight:600;text-decoration:none">${esc(i.title)}</a><br><span style="color:#55555c;font-size:13px">${esc(i.detail)}</span></p>`).join("\n")}
<p style="font-size:13px;color:#6d6d73">Mở <a href="${base}" style="color:#6610cf">DNA workspace</a>. Tắt email trong mục Cá nhân.</p></div>`;
}

/** Gửi email qua Resend. Trả false nếu chưa cấu hình hoặc gửi lỗi; không ném lỗi vì tin trong app là kênh chính. */
export async function sendEmail(to: string, n: { title: string; body: string; items: NoticeItem[] }, idempotencyKey: string): Promise<boolean> {
  const { RESEND_API_KEY: key, EMAIL_FROM: from } = process.env;
  if (!key || !from) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject: n.title, html: emailHtml(n) }),
    });
    if (!r.ok) console.error("[email]", r.status, (await r.text()).slice(0, 300));
    return r.ok;
  } catch (e) { console.error("[email]", e); return false; }
}

export async function sendPush(userId: string, n: { title: string; body: string; url: string }): Promise<number> {
  const { NEXT_PUBLIC_VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  if (!pub || !priv) return 0;
  const db = serviceDb();
  const { data } = await db.from("push_subscriptions").select("*").eq("user_id", userId);
  let sent = 0;
  await Promise.all((data ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(n), {
        vapidDetails: { subject: siteUrl().startsWith("https") ? siteUrl() : "https://dna.vn", publicKey: pub, privateKey: priv }, timeout: 10_000,
      });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // Trình duyệt đã huỷ đăng ký.
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      else console.error("[push]", code ?? e);
    }
  }));
  return sent;
}
