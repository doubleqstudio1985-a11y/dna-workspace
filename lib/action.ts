import "server-only";
import { refresh } from "next/cache";
import { z } from "zod";
import { currentUser } from "./auth";
import { friendly } from "./review";
import { userDb } from "./supabase";
import type { Profile, Result } from "./types";

export const uuid = z.guid();
export type UserDb = Awaited<ReturnType<typeof userDb>>;
/** Lỗi có câu báo hiện thẳng cho người dùng. */
export class Say extends Error {}

export async function run<T extends object = object>(fn: (db: UserDb, me: Profile) => Promise<(T & { undo?: string }) | void>): Promise<Result<T>> {
  try {
    const me = await currentUser();
    if (!me) return { ok: false, error: "Phiên đăng nhập đã hết, tải lại trang để đăng nhập." };
    const extra = await fn(await userDb(), me);
    refresh();
    return { ok: true, ...(extra ?? ({} as T)) };
  } catch (e) {
    const { code, message } = e as { code?: string; message: string };
    if (e instanceof Say) return { ok: false, error: message };
    if (e instanceof z.ZodError) return { ok: false, error: "Dữ liệu nhập chưa hợp lệ, kiểm tra lại." };
    // P0001 và 42501 do hàm của mình ném ra đã là tiếng Việt; lỗi RLS gốc thì không.
    if (code === "P0001" || (code === "42501" && !/row-level|permission denied/.test(message))) return { ok: false, error: message };
    if (code === "42501" || code === "PGRST116") return { ok: false, error: "Bạn không có quyền làm việc này." };
    if (code === "23505") return { ok: false, error: "Mục này đã có rồi." };
    if (code === "23514") return { ok: false, error: message.includes("blocked_needs_reason") ? "Bị chặn thì cần ghi đang chờ ai." : "Dữ liệu nhập chưa hợp lệ, kiểm tra lại." };
    const said = friendly(e);
    if (said.startsWith("Có lỗi")) console.error("[action]", e);
    return { ok: false, error: said };
  }
}
