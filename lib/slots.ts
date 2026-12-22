import { vn } from "./time";

export interface SlotSettings { brief_at: string; checkins_at: string[] }
const min = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
/** Khung cuối còn được gửi bù đến 18:00, sau đó coi là ngoài giờ. */
const LAST = 18 * 60;

/** Khung giờ cần chạy tại thời điểm này, hoặc null (cuối tuần, ngoài giờ, chưa tới giờ). */
export function dueSlot(now: Date, s: SlotSettings): { day: string; slot: string; kind: "ban_tin" | "check_in" } | null {
  const t = vn(now);
  if (t.dow === 0 || t.dow === 6 || t.minutes >= LAST) return null;
  const all = [
    { slot: s.brief_at.slice(0, 5), kind: "ban_tin" as const },
    ...s.checkins_at.map((c) => ({ slot: c.slice(0, 5), kind: "check_in" as const })),
  ].filter((x) => min(x.slot) <= t.minutes).sort((a, b) => min(b.slot) - min(a.slot));
  return all.length ? { day: t.day, ...all[0] } : null;
}
