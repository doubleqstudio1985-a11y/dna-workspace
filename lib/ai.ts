import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { serviceDb } from "./supabase";

// Theo kế hoạch: Sonnet cho chat, soát bài, lên việc, bản tin; Haiku cho việc nhỏ.
const MODELS = {
  main: { id: "claude-sonnet-5-6", in: 2, out: 10, read: 0.1, write: 2.5 },
  small: { id: "claude-haiku-5-5", in: 0.1, out: 0.5, read: 0.01, write: 0.125 },
} as const;

/** Lỗi có câu báo tiếng Việt để hiện thẳng cho người dùng. */
export class AiError extends Error {}

const explain = (e: unknown): string => {
  if (e instanceof AiError) return e.message;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "AI tạm không chạy: khoá Claude API chưa đúng hoặc đã tắt.";
  if (e instanceof Anthropic.RateLimitError) return "AI đang quá tải hoặc hết hạn mức, thử lại sau ít phút.";
  if (e instanceof Anthropic.BadRequestError) return "AI không xử lý được yêu cầu này (có thể tài liệu quá dài hoặc hết ngân sách API).";
  if (e instanceof Anthropic.APIConnectionError) return "AI tạm không kết nối được, thử lại sau.";
  if (e instanceof Anthropic.APIError) return "AI đang gặp sự cố, thử lại sau ít phút.";
  return "AI tạm không chạy.";
};

export interface AiCall<S extends z.ZodType> {
  purpose: string;
  model?: keyof typeof MODELS;
  /** Phần ổn định (luật, playbook), được cache. */
  system: string;
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  userId?: string | null;
  projectId?: string | null;
  /** Nhận toàn bộ JSON đã sinh tới thời điểm đó. */
  onJson?: (partial: string) => void;
}

/** Gọi Claude, bắt buộc trả JSON đúng schema, ghi nhật ký chi phí mỗi lần chạy. */
export async function askJson<S extends z.ZodType>(c: AiCall<S>): Promise<z.infer<S>> {
  const m = MODELS[c.model ?? "main"];
  const started = Date.now();
  let usage: Anthropic.Beta.BetaUsage | null = null;
  try {
    if (!process.env.ANTHROPIC_API_KEY) throw new AiError("AI tạm không chạy: chưa cài khoá Claude API.");
    const client = new Anthropic({ timeout: 240_000 });
    const stream = client.beta.messages.stream({
      model: m.id,
      max_tokens: c.maxTokens ?? 16000,
      system: [{ type: "text", text: c.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: c.content }],
      output_config: { effort: c.effort ?? "medium", format: betaZodOutputFormat(c.schema) },
      // Haiku không có model dự phòng khi bị bộ lọc từ chối nhầm.
      ...(m === MODELS.main && { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
    });
    if (c.onJson) stream.on("text", (_delta, snapshot) => c.onJson!(snapshot));
    const msg = await stream.finalMessage();
    usage = msg.usage;
    if (msg.stop_reason === "refusal") throw new AiError("AI từ chối xử lý nội dung này.");
    if (msg.stop_reason === "max_tokens") throw new AiError("Câu trả lời của AI quá dài nên bị cắt, thử chia nhỏ yêu cầu.");
    if (msg.stop_reason !== "end_turn") throw new AiError("AI trả về sai định dạng, thử lại.");
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    let json: unknown;
    try { json = JSON.parse(text); } catch { throw new AiError("AI trả về sai định dạng, thử lại."); }
    const parsed = c.schema.safeParse(json);
    if (!parsed.success) throw new AiError("AI trả về sai định dạng, thử lại.");
    await log(null);
    return parsed.data;
  } catch (e) {
    console.error(`[ai:${c.purpose}]`, e);
    await log(e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 500) : "Lỗi lạ");
    throw new AiError(explain(e));
  }

  async function log(error: string | null) {
    const u = usage;
    const read = u?.cache_read_input_tokens ?? 0, write = u?.cache_creation_input_tokens ?? 0;
    // Nhật ký hỏng không được làm hỏng việc chính.
    const { error: dbError } = await serviceDb().from("ai_runs").insert({
      purpose: c.purpose, model: m.id, user_id: c.userId ?? null, project_id: c.projectId ?? null,
      status: error ? "loi" : "ok", error,
      input_tokens: u?.input_tokens ?? 0, cache_read_tokens: read, cache_write_tokens: write,
      output_tokens: u?.output_tokens ?? 0,
      cost_usd: ((u?.input_tokens ?? 0) * m.in + read * m.read + write * m.write + (u?.output_tokens ?? 0) * m.out) / 1e6,
      duration_ms: Date.now() - started,
    });
    if (dbError) console.error("[ai_runs]", dbError.message);
  }
}

/** Đọc dần giá trị của khoá chuỗi đầu tiên trong JSON đang sinh dở, để hiện chữ ngay. */
export function partialString(json: string, key: string): string {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(json);
  if (!m) return "";
  let s = json.slice(m.index + m[0].length);
  const end = /(?<!\\)(?:\\\\)*"/.exec(s);
  if (end) s = s.slice(0, end.index + end[0].length - 1);
  // Bỏ chuỗi thoát còn dở ở cuối (\ hoặc \u12).
  for (let cut = 0; cut <= 6; cut++) {
    try { return JSON.parse(`"${s.slice(0, s.length - cut)}"`) as string; } catch {}
  }
  return "";
}
