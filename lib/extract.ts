import type Anthropic from "@anthropic-ai/sdk";
import JSZip from "jszip";

/** Lỗi đọc tài liệu, câu báo hiện thẳng cho người dùng. */
export class DocError extends Error {}

const MAX_UNZIPPED = 30_000_000;
const unxml = (s: string) => s.replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const num = (s: string) => Number(/(\d+)\.xml$/.exec(s)?.[1] ?? 0);

async function office(bytes: Buffer, ext: string): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  let total = 0;
  const read = async (path: string) => {
    const s = (await zip.file(path)?.async("string")) ?? "";
    if ((total += s.length) > MAX_UNZIPPED) throw new DocError("Tài liệu quá lớn.");
    return s;
  };
  const list = (re: RegExp) => Object.keys(zip.files).filter((f) => re.test(f)).sort((a, b) => num(a) - num(b));
  if (ext === "docx") {
    return (await read("word/document.xml")).split("</w:p>").map(unxml).join("\n");
  }
  if (ext === "pptx") {
    const out: string[] = [];
    for (const f of list(/^ppt\/slides\/slide\d+\.xml$/)) {
      out.push(`--- Slide ${num(f)} ---\n` + (await read(f)).split("</a:p>").map(unxml).filter((x) => x.trim()).join("\n"));
    }
    return out.join("\n\n");
  }
  const shared = (await read("xl/sharedStrings.xml")).split("</si>").map(unxml);
  const out: string[] = [];
  for (const f of list(/^xl\/worksheets\/sheet\d+\.xml$/)) {
    const rows = (await read(f)).match(/<row[\s\S]*?<\/row>/g) ?? [];
    out.push(`--- Sheet ${num(f)} ---\n` + rows.map((r) => (r.match(/<c[ >][\s\S]*?<\/c>/g) ?? []).map((c) => {
      const v = unxml(/<v>([\s\S]*?)<\/v>/.exec(c)?.[1] ?? /<is>([\s\S]*?)<\/is>/.exec(c)?.[1] ?? "");
      return /t="s"/.test(c) ? shared[+v] ?? "" : v;
    }).join(" | ")).join("\n"));
  }
  return out.join("\n\n");
}

/** Đổi một file thành phần nội dung gửi cho Claude. PDF gửi nguyên để đọc được cả bảng và hình. */
export async function toContent(f: { name: string; mime: string; bytes: Buffer }): Promise<Anthropic.Beta.BetaContentBlockParam> {
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  if (f.mime === "application/pdf" || ext === "pdf") {
    return { type: "document", title: f.name.slice(0, 200), source: { type: "base64", media_type: "application/pdf", data: f.bytes.toString("base64") } };
  }
  let text: string;
  const kind = ["docx", "pptx", "xlsx"].find((x) => x === ext)
    ?? (f.mime.includes("wordprocessingml") ? "docx" : f.mime.includes("presentationml") ? "pptx" : f.mime.includes("spreadsheetml") ? "xlsx" : null);
  if (kind) {
    try { text = await office(f.bytes, kind); } catch (e) {
      throw e instanceof DocError ? e : new DocError(`Không mở được “${f.name}”, file có thể bị hỏng hoặc có mật khẩu.`);
    }
  } else if (f.mime.startsWith("text/") || ["txt", "md", "csv"].includes(ext)) {
    text = f.bytes.toString("utf8");
  } else throw new DocError(`Chưa đọc được loại file “${f.name}”. Dùng PDF, Word, PowerPoint, Excel, Google Docs, Slides hoặc Sheets.`);
  if (text.trim().length < 40) throw new DocError(`“${f.name}” gần như không có chữ để đọc. Thử xuất ra PDF.`);
  if (text.length > 600_000) throw new DocError(`“${f.name}” quá dài, hãy tách bớt.`);
  return { type: "document", title: f.name.slice(0, 200), source: { type: "text", media_type: "text/plain", data: text } };
}
