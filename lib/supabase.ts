import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env } from "./env";

/** Client chạy bằng quyền của người đang đăng nhập: mọi truy vấn đều qua RLS. */
export async function userDb() {
  const store = await cookies();
  return createServerClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        // Server Component không ghi được cookie; proxy.ts lo việc làm mới phiên.
        try { for (const c of list) store.set(c.name, c.value, c.options); } catch {}
      },
    },
  });
}

/** Client bỏ qua RLS. Chỉ dùng sau khi đã kiểm tra quyền, hoặc trong lịch chạy nền. */
export function serviceDb() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export type Db = ReturnType<typeof serviceDb>;

/** Lấy dữ liệu, ném lỗi thay vì im lặng trả null. */
export async function must<T>(q: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>) {
  const { data, error } = await q;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as NonNullable<T>;
}
