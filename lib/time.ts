// Mọi giờ trong app là giờ Việt Nam (UTC+7, không đổi giờ mùa hè).
const OFFSET = 7 * 3600_000;
const DAY = 86400_000;
export const WORK_START = 8 * 60 + 30;
export const WORK_END = 17 * 60 + 30;
const DOW = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
const pad = (n: number) => String(n).padStart(2, "0");

export function vn(d: Date | string | number) {
  const x = new Date(new Date(d).getTime() + OFFSET);
  return {
    day: x.toISOString().slice(0, 10),
    dow: x.getUTCDay(),
    minutes: x.getUTCHours() * 60 + x.getUTCMinutes(),
    dd: x.getUTCDate(), mm: x.getUTCMonth() + 1,
    hhmm: `${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`,
  };
}
/** 'YYYY-MM-DD' + 'HH:mm' giờ Việt Nam -> Date */
export const fromVn = (day: string, hhmm = "17:00") => new Date(`${day}T${hhmm}:00+07:00`);
export const isWeekend = (d: Date) => [0, 6].includes(vn(d).dow);
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** Số giờ làm việc (8:30 đến 17:30, thứ 2 đến thứ 6) giữa hai mốc. */
export function workingHours(from: Date, to: Date): number {
  let total = 0;
  for (let day = vn(from).day; day <= vn(to).day; day = addDays(day, 1)) {
    if (isWeekend(fromVn(day, "12:00"))) continue;
    const a = Math.max(+from, +fromVn(day, "08:30"));
    const b = Math.min(+to, +fromVn(day, "17:30"));
    if (b > a) total += b - a;
  }
  return total / 3600_000;
}

/** Hạn mới gợi ý: 17:00 ngày làm việc kế tiếp. */
export function nextWorkday(now: Date): Date {
  let day = addDays(vn(now).day, 1);
  while (isWeekend(fromVn(day))) day = addDays(day, 1);
  return fromVn(day);
}

export function fmtDue(due: string | Date | null, now: Date = new Date()): string {
  if (!due) return "Chưa có hạn";
  const d = vn(due), diff = dayDiff(vn(now).day, d.day);
  const when = diff === 0 ? "hôm nay" : diff === 1 ? "ngày mai" : diff === -1 ? "hôm qua"
    : `${DOW[d.dow]} ${pad(d.dd)}/${pad(d.mm)}`;
  return `${d.hhmm} ${when}`;
}
export const fmtDay = (d: Date | string) => {
  const x = vn(d);
  return `${DOW[x.dow]} ${pad(x.dd)}/${pad(x.mm)}`;
};
export const fmtTime = (d: Date | string) => {
  const x = vn(d);
  return x.day === vn(new Date()).day ? x.hhmm : `${x.hhmm} ${pad(x.dd)}/${pad(x.mm)}`;
};
/** Giá trị cho <input type="datetime-local"> */
export const toInput = (d: string | null) => (d ? `${vn(d).day}T${vn(d).hhmm}` : "");
export const fromInput = (v: string) => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(v);
  if (!m) return null;
  const d = fromVn(m[1], m[2] ?? "17:00");
  return isNaN(+d) || vn(d).day !== m[1] ? null : d.toISOString();
};
/** Lịch 21 ngày tới để AI không tính nhầm thứ và ngày. */
export const calendar = (now: Date) => Array.from({ length: 21 }, (_, i) => {
  const day = addDays(vn(now).day, i);
  return `${DOW[vn(fromVn(day)).dow]} = ${day}`;
}).join("; ");
