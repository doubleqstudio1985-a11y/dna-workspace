import "server-only";
import { friendly } from "./review";

/**
 * Gửi câu trả lời của AI về trình duyệt theo từng dòng JSON:
 * {"t":"da_gui"} | {"t":"chu","v":"..."} | {"t":"loi","v":"..."} | {"t":"xong"}
 */
export function streamReply(tag: string, work: (onText: (v: string) => void) => Promise<void>): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(c) {
      // Người dùng đóng trang thì AI vẫn làm xong và lưu câu trả lời.
      const send = (o: object) => { try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch {} };
      send({ t: "da_gui" });
      let last = "";
      try {
        await work((v) => { if (v !== last) send({ t: "chu", v: (last = v) }); });
        send({ t: "xong" });
      } catch (e) {
        if (friendly(e).startsWith("Có lỗi")) console.error(`[${tag}]`, e);
        send({ t: "loi", v: friendly(e) });
      }
      try { c.close(); } catch {}
    },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
