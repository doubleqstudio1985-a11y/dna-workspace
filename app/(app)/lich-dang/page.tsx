import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { CampaignButton } from "@/components/post-form";
import { PostFilter } from "@/components/post-filter";
import { postLate, PostLink, PostPill } from "@/components/post-bits";
import { requireUser } from "@/lib/auth";
import { readAll } from "@/lib/data";
import { postWorld } from "@/lib/post-data";
import { userDb } from "@/lib/supabase";
import { addDays, fmtDay, fromVn, vn } from "@/lib/time";
import type { Post } from "@/lib/types";

export const metadata: Metadata = { title: "Lịch đăng" };
const isDay = z.iso.date();

export default async function Calendar({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireUser(), db = await userDb(), q = await searchParams, today = vn(new Date()).day;
  const base = isDay.safeParse(q.tuan).success ? q.tuan! : today;
  const mon = addDays(base, -((vn(fromVn(base)).dow + 6) % 7)), days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const id = (v?: string) => (z.guid().safeParse(v).success ? v! : undefined);
  const pid = id(q.du_an), cid = id(q.campaign), source = ["dna", "khach", "doi_tac"].includes(q.nguon ?? "") ? q.nguon! : undefined;
  const load = (timed: boolean) => readAll<Post>((a, b) => {
    let x = db.from("posts").select("*");
    x = timed ? x.gte("publish_at", fromVn(mon, "00:00").toISOString()).lt("publish_at", fromVn(addDays(mon, 7), "00:00").toISOString()) : x.is("publish_at", null).neq("status", "da_dang");
    if (pid) x = x.eq("project_id", pid);
    if (cid) x = x.eq("campaign_id", cid);
    if (source) x = x.eq("source", source);
    return x.order("publish_at").order("created_at").order("id").range(a, b);
  });
  const [w, timed, loose] = await Promise.all([postWorld(db, me), load(true), load(false)]);
  const active = new Set(w.active.map((p) => p.id)), posts = timed.filter((p) => active.has(p.project_id) || p.project_id === pid), idle = loose.filter((p) => active.has(p.project_id));
  const campaigns = w.campaigns.filter((c) => (pid ? c.project_id === pid : active.has(c.project_id))), campaign = campaigns.find((c) => c.id === cid);
  const go = (tuan: string) => `/lich-dang?${new URLSearchParams(Object.entries({ tuan, du_an: pid, campaign: cid, nguon: source }).filter((e): e is [string, string] => !!e[1]))}`;
  const make = (ngay?: string) => `/bai/moi?${new URLSearchParams(Object.entries({ ngay, du_an: pid ?? campaign?.project_id, campaign: cid }).filter((e): e is [string, string] => !!e[1]))}`;
  const risky = posts.filter((p) => !["da_duyet", "da_dang"].includes(p.status) || p.hold_reason).length;
  const own = pid ?? campaign?.project_id;
  return (
    <div className="page wide">
      <header className="stack">
        <div className="row between"><h1>Lịch đăng</h1>{w.active.length > 0 && <Link className="btn pri" href={make()}>Tạo bài</Link>}</div>
        <PostFilter projects={w.active} campaigns={campaigns} />
        <div className="row between">
          <div className="row"><Link className="btn sm" href={go(addDays(mon, -7))} aria-label="Tuần trước">‹</Link><b>{fmtDay(fromVn(mon))} đến {fmtDay(fromVn(days[6]))}</b><Link className="btn sm" href={go(addDays(mon, 7))} aria-label="Tuần sau">›</Link>{!days.includes(today) && <Link className="btn sm" href={go(today)}>Tuần này</Link>}</div>
          {own && w.lead(own) && <div className="row">{campaign && <CampaignButton key={campaign.id} projectId={own} campaign={campaign}>Sửa brief campaign</CampaignButton>}<CampaignButton projectId={own}>Tạo campaign</CampaignButton></div>}
        </div>
        <p className="note">{posts.length ? `${posts.length} bài trong tuần${risky ? `, ${risky} bài chưa sẵn sàng đăng` : ", tất cả đã duyệt"}.` : "Tuần này chưa có bài nào."}</p>
      </header>
      <div className="week">{days.map((d) => {
        const list = posts.filter((p) => vn(p.publish_at!).day === d);
        return (
          <section key={d} aria-label={fmtDay(fromVn(d))} data-today={d === today || undefined} data-empty={!list.length || undefined}>
            <header><h2>{fmtDay(fromVn(d))}</h2>{w.active.length > 0 && <Link href={make(d)} aria-label={`Tạo bài đăng ${fmtDay(fromVn(d))}`}>+</Link>}</header>
            {list.map((p) => <Link key={p.id} className="slot" href={`/bai/${p.id}`}><span className="meta"><time className={postLate(p) ? "late" : ""}>{vn(p.publish_at!).hhmm}</time><span>{p.channel}</span></span><b>{p.title}</b><small>{p.author_name}</small><PostPill post={p} /></Link>)}
          </section>);
      })}</div>
      {idle.length > 0 && <section className="stack tight" aria-labelledby="h-idle"><h2 id="h-idle">Chưa có giờ đăng</h2><ul className="cols">{idle.map((p) => <li key={p.id}><PostLink post={p} names={w.names} /></li>)}</ul></section>}
    </div>
  );
}
