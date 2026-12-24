"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Bộ lọc nằm trên địa chỉ trang, nên gửi link cho nhau vẫn đúng. */
export function PostFilter({ projects, campaigns }: { projects: { id: string; name: string }[]; campaigns: { id: string; name: string }[] }) {
  const q = useSearchParams(), router = useRouter(), path = usePathname();
  const set = (k: string, v: string, drop?: string) => {
    const n = new URLSearchParams(q);
    if (v) n.set(k, v); else n.delete(k);
    if (drop) n.delete(drop);
    router.replace(`${path}?${n}`, { scroll: false });
  };
  const box = (k: string, all: string, list: { id: string; name: string }[], drop?: string) => (
    <select className="in" aria-label={all} value={q.get(k) ?? ""} onChange={(e) => set(k, e.target.value, drop)}><option value="">{all}</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>);
  return (
    <div className="filters">
      {box("du_an", "Mọi dự án", projects, "campaign")}
      {campaigns.length > 0 && box("campaign", "Mọi campaign", campaigns)}
      {box("nguon", "Mọi nguồn", [{ id: "dna", name: "Page DNA" }, { id: "khach", name: "Page khách" }, { id: "doi_tac", name: "KOL, đối tác" }])}
    </div>
  );
}
