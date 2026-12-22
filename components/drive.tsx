"use client";
import { useState } from "react";
import { useToast } from "./ui";

/* Google Picker nạp từ apis.google.com, không có kiểu sẵn. */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { gapi?: any; google?: any } }

let ready: Promise<void> | null = null;
const load = () => (ready ??= new Promise<void>((ok, no) => {
  const s = document.createElement("script");
  s.src = "https://apis.google.com/js/api.js";
  s.onload = () => window.gapi.load("picker", { callback: ok, onerror: no });
  s.onerror = () => { ready = null; s.remove(); no(new Error("Không tải được Google Picker.")); };
  document.head.append(s);
}));

export interface Picked { id: string; name: string; url: string }

/** Chọn file hoặc thư mục trên Drive. Chọn ở đây cũng là cấp quyền cho app đọc đúng file đó. */
export function DriveButton({ onPick, folder, fileId, multi, children, className = "btn" }: {
  onPick: (files: Picked[]) => void; folder?: boolean; fileId?: string; multi?: boolean; children: React.ReactNode; className?: string;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const key = process.env.NEXT_PUBLIC_GOOGLE_API_KEY, app = process.env.NEXT_PUBLIC_GOOGLE_APP_ID;
      if (!key || !app) throw new Error("Chưa cài kết nối Google Drive cho app.");
      const r = await fetch("/api/google/picker", { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      await load();
      const p = window.google.picker;
      const view = folder
        ? new p.DocsView(p.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes("application/vnd.google-apps.folder")
        : new p.DocsView(p.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false);
      if (fileId) view.setFileIds(fileId);
      const b = new p.PickerBuilder().addView(view).setOAuthToken(j.token).setDeveloperKey(key).setAppId(app).setLocale("vi")
        .setCallback((d: any) => { if (d.action === p.Action.PICKED) onPick(d.docs.map((x: any) => ({ id: x.id, name: x.name, url: x.url }))); });
      if (!folder && !fileId) b.addView(new p.DocsView(p.ViewId.DOCS).setEnableDrives(true).setIncludeFolders(true));
      if (multi) b.enableFeature(p.Feature.MULTISELECT_ENABLED);
      b.enableFeature(p.Feature.SUPPORT_DRIVES);
      b.build().setVisible(true);
    } catch (e) { toast({ text: e instanceof Error ? e.message : "Không mở được Google Drive.", bad: true }); } finally { setBusy(false); }
  };
  return <button type="button" className={className} disabled={busy} onClick={open}>{children}</button>;
}
