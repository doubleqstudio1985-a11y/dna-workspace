"use client";
import { useEffect, useState } from "react";
import { removePush, saveMySettings, savePush, setProfile } from "@/app/actions";
import { SIGNALS } from "@/lib/signals";
import type { Profile } from "@/lib/types";
import { useRun, useToast } from "./ui";

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function Push({ onSaved }: { onSaved: () => void }) {
  const [state, setState] = useState<"cho" | "khong" | "tat" | "bat" | "chan">("cho");
  const [run, busy] = useRun();
  const toast = useToast();
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  useEffect(() => {
    void (async () => {
      if (!key || !("serviceWorker" in navigator) || !("PushManager" in window)) return setState("khong");
      if (Notification.permission === "denied") return setState("chan");
      const reg = await navigator.serviceWorker.getRegistration();
      setState((await reg?.pushManager.getSubscription()) ? "bat" : "tat");
    })();
  }, [key]);
  const on = async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "chan" : "tat");
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key!) });
      run(() => savePush(sub.toJSON() as Parameters<typeof savePush>[0]), "Đã bật thông báo trên máy này", () => { setState("bat"); onSaved(); });
    } catch { toast({ text: "Trình duyệt không bật được thông báo.", bad: true }); }
  };
  const off = async () => {
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (sub) { run(() => removePush(sub.endpoint), "Đã tắt trên máy này"); await sub.unsubscribe(); }
    setState("tat");
  };
  if (state === "cho") return null;
  if (state === "khong") return <p className="note">{key ? "Trình duyệt này không nhận được thông báo. Trên iPhone, thêm app vào Màn hình chính rồi mở từ đó." : "Thông báo trình duyệt chưa được cài cho app."}</p>;
  if (state === "chan") return <p className="note">Bạn đã chặn thông báo của trang này. Mở lại trong cài đặt trình duyệt.</p>;
  return <div className="row"><button className="btn" disabled={busy} onClick={state === "bat" ? off : on}>{state === "bat" ? "Tắt thông báo trên máy này" : "Bật thông báo trên máy này"}</button></div>;
}

export function MySettings({ me, s }: { me: Profile; s: { muted: string[]; email_enabled: boolean; push_enabled: boolean } }) {
  const [v, setV] = useState(s);
  const [name, setName] = useState(me.full_name);
  const [run, busy] = useRun();
  const toggle = (k: string) => setV({ ...v, muted: v.muted.includes(k) ? v.muted.filter((m) => m !== k) : [...v.muted, k] });
  return (
    <>
      <section className="card" aria-labelledby="m1"><h2 id="m1">Tên hiển thị</h2>
        <form className="row" onSubmit={(e) => { e.preventDefault(); run(() => setProfile(me.id, { full_name: name }), "Đã lưu tên"); }}><input className="in" style={{ flex: 1 }} aria-label="Tên hiển thị" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} /><button className="btn" disabled={busy || name.trim() === me.full_name}>Lưu</button></form></section>
      <section className="card" aria-labelledby="m2"><h2 id="m2">AI nhắc tôi khi</h2>
        <div>{Object.entries({ ban_tin: "Bản tin mỗi sáng", ...SIGNALS }).map(([k, label]) => <label key={k} className="chk"><input type="checkbox" checked={!v.muted.includes(k)} onChange={() => toggle(k)} />{label}</label>)}</div>
        <h3>Gửi qua</h3>
        <div><label className="chk"><input type="checkbox" checked={v.email_enabled} onChange={(e) => setV({ ...v, email_enabled: e.target.checked })} />Email (bản tin sáng, việc sắp hạn hoặc trễ)</label>
          <label className="chk"><input type="checkbox" checked={v.push_enabled} onChange={(e) => setV({ ...v, push_enabled: e.target.checked })} />Thông báo trình duyệt, trên các máy đã bật</label></div>
        <Push onSaved={() => { if (!v.push_enabled) setV({ ...v, push_enabled: true }); }} />
        <div className="row"><button className="btn pri" disabled={busy} onClick={() => run(() => saveMySettings(v), "Đã lưu")}>Lưu cách nhắc</button></div></section>
    </>
  );
}
