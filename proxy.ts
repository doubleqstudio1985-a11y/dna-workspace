import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Làm mới phiên đăng nhập và đưa người chưa đăng nhập về trang đăng nhập.
// Đây chỉ là lớp tiện dụng; quyền thật nằm ở RLS và requireUser().
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list, headers) => {
          for (const c of list) request.cookies.set(c.name, c.value);
          response = NextResponse.next({ request });
          for (const c of list) response.cookies.set(c.name, c.value, c.options);
          for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
        },
      },
    },
  );
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Phiên đăng nhập đã hết, tải lại trang để đăng nhập." }, { status: 401 });
    }
    const url = new URL("/dang-nhap", request.url);
    url.searchParams.set("tiep", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/|dang-nhap|auth/|api/cron|sw.js|favicon.ico|icon|manifest|.*\\.(?:svg|png|ico)$).*)"],
};
