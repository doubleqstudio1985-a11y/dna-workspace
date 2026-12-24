import type Anthropic from "@anthropic-ai/sdk";
import { currentUser, isLead } from "@/lib/auth";
import { postAssistant, projectContext } from "@/lib/data";
import { DocError, toContent } from "@/lib/extract";
import { fileIdOf, readDrive } from "@/lib/google";
import { planFromDocs } from "@/lib/plan";
import { friendly } from "@/lib/review";
import { userDb } from "@/lib/supabase";

export const maxDuration = 300;

/** Đọc proposal (link Drive hoặc file tải lên) và đưa thẻ nháp việc vào chat dự án. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Phiên đăng nhập đã hết, tải lại trang để đăng nhập." }, { status: 401 });
  try {
    const form = await req.formData().catch(() => { throw new DocError("File tải lên quá lớn. File trên 4 MB thì đưa lên Drive rồi chọn từ Drive."); });
    const ctx = await projectContext(await userDb(), String(form.get("projectId")));
    if (!ctx || !isLead(me, ctx.members, ctx.project.id)) throw new DocError("Chỉ Lead dự án lên kế hoạch được.");

    const links = String(form.get("links") ?? "").split(/\s+/).filter(Boolean).slice(0, 4);
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, 4);
    if (!links.length && !files.length) throw new DocError("Chọn ít nhất một tài liệu.");

    const docs: Anthropic.Beta.BetaContentBlockParam[] = [];
    const skipped: string[] = [];
    const add = async (label: string, get: () => Promise<Parameters<typeof toContent>[0]>) => {
      try { docs.push(await toContent(await get())); } catch (e) { skipped.push(`${label}: ${friendly(e)}`); }
    };
    for (const l of links) {
      const id = fileIdOf(l);
      if (!id) skipped.push(`${l}: không phải link Google Drive.`);
      else await add(l, () => readDrive(me.id, id));
    }
    for (const f of files) await add(f.name, async () => ({ name: f.name, mime: f.type, bytes: Buffer.from(await f.arrayBuffer()) }));
    // Không đọc được gì thì báo lỗi, không gọi AI và không tạo việc.
    if (!docs.length) throw new DocError(skipped.join("\n"));

    const priv = form.get("priv") === "1";
    if (priv) await postAssistant({ user_id: me.id, kind: "user", body: `Lên việc cho ${ctx.project.name} từ ${docs.length} tài liệu${files.length ? `: ${files.map((f) => f.name).join(", ")}` : ""}` });
    const count = await planFromDocs({
      priv, me, ctx, docs, skipped, launch: String(form.get("launch") ?? "").slice(0, 20), note: String(form.get("note") ?? "").slice(0, 2000),
    });
    return Response.json({ count, skipped });
  } catch (e) {
    if (friendly(e).startsWith("Có lỗi")) console.error("[plan]", e);
    return Response.json({ error: friendly(e) }, { status: 400 });
  }
}
