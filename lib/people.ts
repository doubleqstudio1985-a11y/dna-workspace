const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
const tokens = (s: string) => s.toLowerCase().normalize("NFC").trim().split(/\s+/).filter(Boolean);

/**
 * Tìm người theo tên gọi trong tin nhắn ("Duyên", "Quốc Anh").
 * Trùng nhiều người thì trả null, để người dùng tự chọn trên thẻ.
 */
export function findPerson<T extends { id: string; full_name: string }>(name: string, people: T[]): T | null {
  const q = tokens(name);
  if (!q.length) return null;
  const one = (xs: T[]) => (xs.length === 1 ? xs[0] : null);
  const exact = people.filter((p) => tokens(p.full_name).join(" ") === q.join(" "));
  if (exact.length) return one(exact);
  const suffix = people.filter((p) => tokens(p.full_name).slice(-q.length).join(" ") === q.join(" "));
  if (suffix.length) return one(suffix);
  const f = fold(name);
  return one(people.filter((p) => fold(p.full_name) === f || fold(p.full_name).endsWith(" " + f)));
}

export function mentionIds(text: string, people: { id: string; full_name: string }[]): string[] {
  // Tên dài trước, để "@Trúc Duyên" không bị hiểu là "@Trúc".
  let rest = text;
  const out: string[] = [];
  for (const p of [...people].sort((a, b) => b.full_name.length - a.full_name.length)) {
    const tag = "@" + p.full_name;
    if (rest.includes(tag)) { out.push(p.id); rest = rest.split(tag).join(" "); }
  }
  return out;
}

export const initials = (n: string) => {
  const w = n.replace(/[^\p{L}\p{N}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return (w.length ? w.slice(-2).map((x) => x[0]).join("") : "?").toUpperCase();
};
