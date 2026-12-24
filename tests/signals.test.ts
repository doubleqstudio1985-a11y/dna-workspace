import { describe, expect, it } from "vitest";
import { computeSignals, pickSignals, type SigPost, type SigProject, type SigTask } from "@/lib/signals";
import { dueSlot } from "@/lib/slots";
import { findPerson, mentionIds } from "@/lib/people";
import { fromInput, fromVn, workingHours } from "@/lib/time";

// Thứ 3, 22/12/2026
const at = (hhmm: string, day = "2026-12-22") => fromVn(day, hhmm);
const now = at("11:00");
const task = (o: Partial<SigTask>): SigTask => ({
  id: "t1", project_id: "p", title: "Bài mass com", status: "dang_lam", due_at: null, assignee_id: "duyen",
  waiting_on: "", blocked_at: null, submitted_at: null, updated_at: now.toISOString(), ...o,
});
const proj = (tasks: SigTask[], o: Partial<SigProject> = {}): SigProject => ({
  id: "p", name: "Dự án Mẫu", leads: ["lead"], names: { lead: "Lead", duyen: "Duyên", linh: "Linh" },
  tasks, unreadMentions: [], ...o,
});
const brief = (p: SigProject, n = now) => computeSignals(p, n).map((s) => `${s.user_id}:${s.signal}`).sort();

describe("K8: đúng tín hiệu, đúng người", () => {
  it("trễ hạn báo PIC và lead, kèm hạn mới gợi ý", () => {
    const p = proj([task({ due_at: at("10:00").toISOString() })]);
    expect(brief(p)).toEqual(["duyen:tre_han", "lead:tre_han"]);
    expect(computeSignals(p, now)[0].suggest_due).toBe(at("17:00", "2026-12-23").toISOString());
  });
  it("hạn trong 24 giờ chỉ báo PIC; đã nộp thì thôi", () => {
    const due_at = at("10:30", "2026-12-23").toISOString();
    expect(brief(proj([task({ due_at })]))).toEqual(["duyen:sap_han"]);
    expect(brief(proj([task({ due_at, status: "cho_duyet", submitted_at: now.toISOString() })]))).toEqual([]);
  });
  it("chờ duyệt tính theo giờ làm việc, không tính đêm và cuối tuần", () => {
    const fri = task({ status: "cho_duyet", submitted_at: at("16:00", "2026-12-18").toISOString() });
    expect(brief(proj([fri]), at("10:00", "2026-12-21"))).toEqual([]);
    expect(brief(proj([fri]), at("11:15", "2026-12-21"))).toEqual(["lead:cho_duyet_lau"]);
    expect(workingHours(at("16:00", "2026-12-18"), at("11:00", "2026-12-21"))).toBe(4);
  });
  it("đứng yên 48 giờ báo PIC; có người trao đổi thì tính là động", () => {
    const old = at("10:00", "2026-12-20").toISOString();
    expect(brief(proj([task({ updated_at: old })]))).toEqual(["duyen:dung_yen"]);
    expect(brief(proj([task({ updated_at: old, last_comment_at: now.toISOString() })]))).toEqual([]);
    expect(brief(proj([task({ updated_at: old, status: "chua_bat_dau", due_at: at("17:00", "2027-01-15").toISOString() })]))).toEqual([]);
  });
  it("quá tải báo lead và gợi ý người nhẹ việc nhất", () => {
    const five = [1, 2, 3, 4, 5].map((i) => task({ id: `t${i}`, due_at: at("17:00", "2026-12-23").toISOString() }));
    const s = computeSignals(proj(five), now).filter((x) => x.signal === "qua_tai");
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ user_id: "lead", title: "Duyên có 5 việc hạn trong 2 ngày" });
  });
  it("nhắc tên quá 2 giờ chưa đọc", () => {
    const m = (h: string) => ({ user_id: "duyen", message_id: "m", task_id: null, body: "@Duyên xem giúp", created_at: at(h).toISOString() });
    expect(brief(proj([], { unreadMentions: [m("08:45")] }))).toEqual(["duyen:nhac_ten"]);
    expect(brief(proj([], { unreadMentions: [m("09:30")] }))).toEqual([]);
  });
  it("ngưỡng riêng của dự án được dùng", () => {
    const p = proj([task({ due_at: at("10:30", "2026-12-23").toISOString() })], { settings: { sap_han_gio: 4 } });
    expect(brief(p)).toEqual([]);
  });
});

describe("K11: việc bị chặn", () => {
  const t = (day: string) => task({ status: "bi_chan", waiting_on: "khách", blocked_at: at("10:00", day).toISOString(), due_at: at("10:00", "2026-12-24").toISOString() });
  it("rời danh sách của PIC, sau 2 ngày lead được báo", () => {
    expect(brief(proj([t("2026-12-21")]))).toEqual([]);
    expect(brief(proj([t("2026-12-20")]))).toEqual(["lead:bi_chan_lau"]);
  });
});

describe("K8, K9: không nhắc trùng, không có gì mới thì im lặng", () => {
  const late = computeSignals(proj([task({ due_at: at("10:00").toISOString(), updated_at: at("10:00", "2026-12-19").toISOString() })]), now);
  it("một việc nhiều tín hiệu chỉ nhắc cái quan trọng nhất", () => {
    const got = pickSignals(late, { muted: {}, alreadySent: new Set() });
    expect(got.map((s) => `${s.user_id}:${s.signal}`)).toEqual(["duyen:tre_han", "lead:tre_han"]);
  });
  it("đã nhắc trong ngày thì không nhắc lại", () => {
    expect(pickSignals(late, { muted: {}, alreadySent: new Set(["duyen|viec:t1", "lead|viec:t1"]) })).toEqual([]);
  });
  it("tôn trọng loại nhắc đã tắt", () => {
    const got = pickSignals(late, { muted: { duyen: ["tre_han", "dung_yen"] }, alreadySent: new Set() });
    expect(got.map((s) => s.user_id)).toEqual(["lead"]);
  });
});

describe("K7: lịch chạy", () => {
  const s = { brief_at: "08:30:00", checkins_at: ["11:00:00", "14:00:00", "17:00:00"] };
  it.each([
    ["08:15", "2026-12-22", null], ["08:30", "2026-12-22", "08:30"], ["09:45", "2026-12-22", "08:30"],
    ["11:00", "2026-12-22", "11:00"], ["16:45", "2026-12-22", "14:00"], ["17:15", "2026-12-22", "17:00"],
    ["18:00", "2026-12-22", null], ["08:30", "2026-12-26", null], ["11:00", "2026-12-27", null],
  ])("%s ngày %s -> %s", (h, d, want) => expect(dueSlot(at(h, d), s)?.slot ?? null).toBe(want));
});

describe("Tên người và ngày giờ", () => {
  const people = [{ id: "1", full_name: "Nguyễn Duyên" }, { id: "2", full_name: "Trần Quốc Anh" }, { id: "3", full_name: "Lê Trúc Duyên" }];
  it("trùng tên thì không đoán", () => {
    expect(findPerson("Duyên", people)).toBeNull();
    expect(findPerson("Trúc Duyên", people)?.id).toBe("3");
    expect(findPerson("quốc anh", people)?.id).toBe("2");
    expect(findPerson("quoc anh", people)?.id).toBe("2");
    expect(findPerson("Hùng", people)).toBeNull();
  });
  it("nhắc tên", () => expect(mentionIds("@Trần Quốc Anh xem nhé", people)).toEqual(["2"]));
  it("ngày sai định dạng hoặc không tồn tại bị loại", () => {
    expect(fromInput("2026-12-23T17:00")).toBe("2026-12-23T10:00:00.000Z");
    expect(fromInput("2026-12-23")).toBe("2026-12-23T10:00:00.000Z");
    expect(fromInput("2026-02-31")).toBeNull();
    expect(fromInput("thứ 4")).toBeNull();
  });
});

describe("Bài đăng: nhắc đúng người đang giữ bài", () => {
  const post = (o: Partial<SigPost>): SigPost => ({
    id: "b1", title: "Bài mở màn", author_name: "DNA", status: "cho_duyet", publish_at: at("20:00").toISOString(), hold_reason: "", assignee_id: "duyen", created_by: "duyen", ...o,
  });
  const say = (o: Partial<SigPost>) => brief(proj([], { posts: [post(o)] }));
  it("sắp đăng mà chưa duyệt: chờ duyệt thì nhắc Lead, còn nháp thì nhắc người viết", () => {
    expect(say({})).toEqual(["lead:bai_gap"]);
    expect(say({ status: "cho_khach" })).toEqual(["lead:bai_gap"]);
    expect(say({ status: "nhap" })).toEqual(["duyen:bai_gap"]);
    expect(say({ status: "can_sua", publish_at: at("09:00").toISOString() })).toEqual(["duyen:bai_gap", "lead:bai_gap"]);
  });
  it("còn xa, đã duyệt, tạm dừng hoặc chưa có giờ thì im", () => {
    expect(say({ publish_at: at("20:00", "2026-12-24").toISOString() })).toEqual([]);
    expect(say({ status: "da_duyet" })).toEqual([]);
    expect(say({ hold_reason: "Chờ" })).toEqual([]);
    expect(say({ publish_at: null })).toEqual([]);
  });
  it("đã duyệt mà quá giờ đăng nửa tiếng thì nhắc người phụ trách", () => {
    expect(say({ status: "da_duyet", publish_at: at("10:45").toISOString() })).toEqual([]);
    expect(say({ status: "da_duyet", publish_at: at("10:00").toISOString() })).toEqual(["duyen:bai_qua_gio"]);
  });
});
