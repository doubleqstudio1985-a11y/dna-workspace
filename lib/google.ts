import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env, siteUrl } from "./env";
import { serviceDb } from "./supabase";

// drive.file: app chỉ thấy file mà người dùng tự chọn qua Google Picker hoặc do app tạo ra.
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const MAX_BYTES = 20 * 1024 * 1024;

export class GoogleError extends Error {
  constructor(message: string, readonly code: "ket_noi" | "quyen" | "khac") { super(message); }
}
export const googleReady = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.TOKEN_ENCRYPTION_KEY);

const key = () => {
  const k = Buffer.from(env("TOKEN_ENCRYPTION_KEY"), "base64");
  if (k.length !== 32) throw new Error("TOKEN_ENCRYPTION_KEY phải là 32 byte dạng base64");
  return k;
};
export function encrypt(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function decrypt(data: string): string {
  const b = Buffer.from(data, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

const redirectUri = () => `${siteUrl()}/api/google/callback`;

export function connectUrl(state: string, email: string): string {
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: redirectUri(), response_type: "code", scope: SCOPE,
    access_type: "offline", prompt: "consent", login_hint: email, state,
  });
}

async function token(params: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET"), ...params }),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, ...j } as { ok: boolean; access_token?: string; refresh_token?: string; scope?: string; error?: string };
}

export async function saveConnection(userId: string, code: string) {
  const t = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
  if (!t.ok || !t.refresh_token) throw new GoogleError("Google không cấp quyền, thử kết nối lại.", "ket_noi");
  if (!t.scope?.split(" ").includes(SCOPE)) throw new GoogleError("Cần tick ô cho phép truy cập Drive khi kết nối.", "ket_noi");
  const { error } = await serviceDb().from("google_connections").upsert({
    user_id: userId, refresh_token_enc: encrypt(t.refresh_token), needs_reconnect: false, updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function connectionStatus(userId: string): Promise<"chua" | "ok" | "ket_noi_lai"> {
  const { data } = await serviceDb().from("google_connections").select("needs_reconnect, refresh_token_enc").eq("user_id", userId).maybeSingle();
  return !data?.refresh_token_enc ? "chua" : data.needs_reconnect ? "ket_noi_lai" : "ok";
}

export async function accessToken(userId: string): Promise<string> {
  const db = serviceDb();
  const { data } = await db.from("google_connections").select("*").eq("user_id", userId).maybeSingle();
  if (!data?.refresh_token_enc) throw new GoogleError("Chưa kết nối Google Drive. Vào Cá nhân để kết nối.", "ket_noi");
  const t = await token({ grant_type: "refresh_token", refresh_token: decrypt(data.refresh_token_enc) });
  if (!t.ok || !t.access_token) {
    // invalid_grant: người dùng đã thu hồi quyền, hoặc token hết hạn (7 ngày ở chế độ thử nghiệm).
    if (t.error === "invalid_grant") {
      await db.from("google_connections").update({ needs_reconnect: true }).eq("user_id", userId);
      throw new GoogleError("Kết nối Google Drive đã hết hạn. Vào Cá nhân để kết nối lại.", "ket_noi");
    }
    throw new GoogleError("Google Drive tạm không phản hồi, thử lại sau.", "khac");
  }
  return t.access_token;
}

export const fileIdOf = (url: string): string | null => {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || !/(^|\.)google\.com$/.test(u.hostname)) return null;
  return /\/(?:d|folders)\/([\w-]{20,})/.exec(u.pathname)?.[1] ?? (/^[\w-]{20,}$/.exec(u.searchParams.get("id") ?? "")?.[0] ?? null);
};

const EXPORT: Record<string, string> = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.presentation": "text/plain",
  "application/vnd.google-apps.spreadsheet": "text/csv",
};
export interface DriveFile { name: string; mime: string; bytes: Buffer }

/** Đọc một file trên Drive bằng quyền của userId. */
export async function readDrive(userId: string, fileId: string): Promise<DriveFile> {
  const auth = { headers: { Authorization: `Bearer ${await accessToken(userId)}` } };
  const base = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const meta = await fetch(`${base}?fields=name,mimeType,size&supportsAllDrives=true`, auth);
  if (meta.status === 404 || meta.status === 403) {
    throw new GoogleError("App chưa có quyền đọc file này. Bấm “Chọn từ Drive” và chọn đúng file để cấp quyền.", "quyen");
  }
  if (!meta.ok) throw new GoogleError("Không đọc được file trên Drive, thử lại sau.", "khac");
  const { name, mimeType, size } = await meta.json() as { name: string; mimeType: string; size?: string };
  if (Number(size ?? 0) > MAX_BYTES) throw new GoogleError(`File “${name}” lớn hơn 20 MB.`, "khac");
  const as = EXPORT[mimeType];
  const r = await fetch(as ? `${base}/export?mimeType=${encodeURIComponent(as)}` : `${base}?alt=media&supportsAllDrives=true`, auth);
  if (!r.ok) throw new GoogleError(`Không tải được nội dung “${name}”.`, "khac");
  return { name, mime: as ?? mimeType, bytes: Buffer.from(await r.arrayBuffer()) };
}

/** Tạo Google Docs từ markdown trong thư mục dự án. */
export async function createDoc(userId: string, title: string, markdown: string, folderId: string): Promise<string> {
  const b = "dna" + randomBytes(12).toString("hex");
  const body = [
    `--${b}`, "Content-Type: application/json; charset=UTF-8", "",
    JSON.stringify({ name: title, mimeType: "application/vnd.google-apps.document", parents: [folderId] }),
    `--${b}`, "Content-Type: text/markdown; charset=UTF-8", "", markdown, `--${b}--`, "",
  ].join("\r\n");
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=webViewLink&supportsAllDrives=true", {
    method: "POST", body,
    headers: { Authorization: `Bearer ${await accessToken(userId)}`, "Content-Type": `multipart/related; boundary=${b}` },
  });
  if (r.status === 404 || r.status === 403) {
    throw new GoogleError("App chưa có quyền ghi vào thư mục dự án. Vào Cài đặt dự án và chọn lại thư mục bằng tài khoản của bạn.", "quyen");
  }
  if (!r.ok) throw new GoogleError("Không tạo được file trên Drive, thử lại sau.", "khac");
  return ((await r.json()) as { webViewLink: string }).webViewLink;
}
