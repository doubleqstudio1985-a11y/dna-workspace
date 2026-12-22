import { beforeAll, describe, expect, it } from "vitest";
import { as, freshDb, login, type Db } from "./helpers";

let db: Db;
let admin: string, lead: string, member: string, other: string;
let flu: string, secret: string, task: string;

const invite = (email: string, name = "", role = "thanh_vien") =>
  db.query("insert into invites (email, full_name, role) values ($1, $2, $3)", [email, name, role]);
const project = async (name: string) =>
  (await db.query<{ id: string }>("insert into projects (name) values ($1) returning id", [name])).rows[0].id;
const taskRow = async (id: string) =>
  (await db.query<Record<string, unknown>>("select * from tasks where id = $1", [id])).rows[0];

beforeAll(async () => {
  db = await freshDb();
  flu = await project("Dự án Mẫu");
  secret = await project("Dự án khác");
  for (const [e, n, r] of [
    ["admin@dna.vn", "Admin", "quan_tri"], ["lead@dna.vn", "Lead", "thanh_vien"],
    ["duyen@dna.vn", "Duyên", "thanh_vien"], ["khac@dna.vn", "Khác", "thanh_vien"],
  ]) await invite(e, n, r);
  await db.query(`insert into invite_projects select id, $1, 'lead' from invites where email = 'lead@dna.vn'`, [flu]);
  await db.query(`insert into invite_projects select id, $1, 'thanh_vien' from invites where email = 'duyen@dna.vn'`, [flu]);
  await db.query(`insert into invite_projects select id, $1, 'thanh_vien' from invites where email = 'khac@dna.vn'`, [secret]);
  task = (await db.query<{ id: string }>(
    "insert into tasks (project_id, title, assignee_label) values ($1, 'Bài mass com 1', ' duyên ') returning id", [flu],
  )).rows[0].id;
  admin = await login(db, "Admin@DNA.vn");
  lead = await login(db, "lead@dna.vn");
  member = await login(db, "duyen@dna.vn");
  other = await login(db, "khac@dna.vn");
});

describe("K1: người được mời đăng nhập", () => {
  it("vào đúng vai trò, đúng dự án", async () => {
    expect(await as(db, admin, "select role from profiles where id = $1", [admin])).toEqual([{ role: "quan_tri" }]);
    expect(await as(db, lead, "select name from projects")).toEqual([{ name: "Dự án Mẫu" }]);
    expect(await as(db, lead, "select role from project_members where user_id = $1", [lead])).toEqual([{ role: "lead" }]);
  });
  it("việc ghi tên họ tự gắn vào tài khoản", async () => {
    expect(await taskRow(task)).toMatchObject({ assignee_id: member, assignee_label: "" });
  });
});

describe("K2: người không được mời bị từ chối, không tạo tài khoản", () => {
  it.each([
    ["Gmail cá nhân", "ai.do@gmail.com", "google"],
    ["@dna.vn chưa mời", "la@dna.vn", "google"],
    ["tên miền giả đuôi giống", "x@evil-dna.vn", "google"],
    ["tên miền con", "x@dna.vn.evil.com", "google"],
  ])("%s", async (_n, email, provider) => {
    await expect(login(db, email, provider)).rejects.toThrow();
    const { rows } = await db.query("select 1 from auth.users where email = $1", [email]);
    expect(rows).toHaveLength(0);
  });
  it("đăng ký bằng mật khẩu với email đã mời cũng bị chặn", async () => {
    await invite("moi@dna.vn");
    await expect(login(db, "moi@dna.vn", "email")).rejects.toThrow(/Google/);
  });
});

describe("K3: gọi thẳng cơ sở dữ liệu vẫn bị khoá", () => {
  it.each(["projects", "tasks", "messages", "activity", "proposals", "project_members"])(
    "người ngoài dự án không đọc được %s", async (table) => {
      await db.query(`insert into messages (project_id, body, kind) values ($1, 'mật', 'ai')`, [flu]);
      await db.query(`insert into proposals (project_id, kind, payload) values ($1, 'tao_viec', '{}')`, [flu]);
      const col = table === "projects" ? "id" : "project_id";
      expect(await as(db, other, `select * from ${table} where ${col} = $1`, [flu])).toEqual([]);
      expect((await as(db, member, `select * from ${table} where ${col} = $1`, [flu])).length).toBeGreaterThan(0);
    });
  it("chưa đăng nhập thì không có quyền gì", async () => {
    await expect(as(db, null, "select * from projects")).rejects.toThrow(/permission denied/);
  });
  it("token Google và bảng chống nhắc trùng không ai đọc được, kể cả Quản trị", async () => {
    await expect(as(db, admin, "select * from google_connections")).rejects.toThrow(/permission denied/);
    await expect(as(db, admin, "select * from nudges")).rejects.toThrow(/permission denied/);
  });
  it("người ngoài không gửi tin, không tạo việc vào dự án", async () => {
    await expect(as(db, other, "insert into messages (project_id, author_id, body) values ($1, $2, 'x')", [flu, other])).rejects.toThrow(/row-level/);
    await expect(as(db, other, "insert into tasks (project_id, title) values ($1, 'x')", [flu])).rejects.toThrow(/row-level/);
  });
  it("không giả danh người khác hay AI khi gửi tin", async () => {
    await expect(as(db, member, "insert into messages (project_id, author_id, body) values ($1, $2, 'x')", [flu, lead])).rejects.toThrow(/row-level/);
    await expect(as(db, member, "insert into messages (project_id, author_id, body, kind) values ($1, $2, 'x', 'ai')", [flu, member])).rejects.toThrow(/permission denied/);
  });
  it("người bị khoá tài khoản mất quyền ngay", async () => {
    await db.query("update profiles set active = false where id = $1", [other]);
    expect(await as(db, other, "select * from projects")).toEqual([]);
    await db.query("update profiles set active = true where id = $1", [other]);
  });
});

describe("Vai trò", () => {
  it("Thành viên không tự nâng quyền", async () => {
    await expect(as(db, member, "update profiles set role = 'quan_tri' where id = $1", [member])).rejects.toThrow(/Quản trị/);
    expect(await as(db, member, "update project_members set role = 'lead' where user_id = $1 returning *", [member])).toEqual([]);
    await expect(as(db, member, "insert into invites (email) values ('ban@dna.vn')")).rejects.toThrow(/row-level/);
  });
  it("Lead thêm Thành viên được nhưng không đặt được Lead", async () => {
    await expect(as(db, lead, "insert into project_members values ($1, $2, 'lead')", [flu, other])).rejects.toThrow(/row-level/);
    await as(db, lead, "insert into project_members (project_id, user_id) values ($1, $2)", [flu, other]);
    await as(db, lead, "delete from project_members where project_id = $1 and user_id = $2", [flu, other]);
  });
  it("Lead không lưu trữ dự án, không ai xoá được dự án", async () => {
    await expect(as(db, lead, "update projects set archived = true where id = $1", [flu])).rejects.toThrow(/Quản trị/);
    await expect(as(db, admin, "delete from projects where id = $1", [flu])).rejects.toThrow(/permission denied/);
  });
  it("không bỏ được Quản trị cuối cùng", async () => {
    await expect(as(db, admin, "update profiles set role = 'thanh_vien' where id = $1", [admin])).rejects.toThrow(/ít nhất một/);
  });
});

describe("Quyền trên việc", () => {
  it("PIC nộp bài được nhưng không tự duyệt, không đổi hạn, không sửa điểm soát", async () => {
    await as(db, member, "update tasks set status = 'cho_duyet', submission_url = 'https://docs.google.com/x' where id = $1", [task]);
    expect(await taskRow(task)).toMatchObject({ status: "cho_duyet", submitted_by: member });
    await expect(as(db, member, "update tasks set status = 'xong' where id = $1", [task])).rejects.toThrow(/Lead/);
    await expect(as(db, member, "update tasks set due_at = now() where id = $1", [task])).rejects.toThrow(/Lead/);
    await expect(as(db, member, `update tasks set review = '{"score":100}' where id = $1`, [task])).rejects.toThrow(/máy chủ/);
  });
  it("Lead trả sửa rồi duyệt; PIC không mở lại việc đã xong", async () => {
    await as(db, lead, "update tasks set status = 'can_sua', feedback = 'Đổi tiêu đề' where id = $1", [task]);
    await as(db, lead, "update tasks set status = 'xong' where id = $1", [task]);
    await expect(as(db, member, "update tasks set status = 'dang_lam' where id = $1", [task])).rejects.toThrow(/Lead/);
    await as(db, lead, "update tasks set status = 'dang_lam' where id = $1", [task]);
  });
  it("Bị chặn phải ghi chờ ai", async () => {
    await expect(as(db, member, "update tasks set status = 'bi_chan' where id = $1", [task])).rejects.toThrow(/blocked_needs_reason/);
    await as(db, member, "update tasks set status = 'bi_chan', waiting_on = 'Khách' where id = $1", [task]);
    expect((await taskRow(task)).blocked_at).toBeTruthy();
    await as(db, member, "update tasks set status = 'dang_lam' where id = $1", [task]);
    expect(await taskRow(task)).toMatchObject({ blocked_at: null, waiting_on: "" });
  });
  it("không giao việc cho người ngoài dự án", async () => {
    await expect(as(db, lead, "update tasks set assignee_id = $2 where id = $1", [task, other])).rejects.toThrow(/chưa ở trong dự án/);
  });
});

describe("Thẻ AI đề xuất và Hoàn tác", () => {
  const card = async (kind: string, payload: unknown) =>
    (await db.query<{ id: string }>("insert into proposals (project_id, kind, payload) values ($1, $2, $3) returning id", [flu, kind, payload])).rows[0].id;
  const apply = async (uid: string, id: string, payload: unknown = null) =>
    (await as<{ b: string }>(db, uid, "select apply_proposal($1, $2) as b", [id, payload]))[0].b;
  const count = async () => Number((await db.query<{ n: number }>("select count(*)::int n from tasks where project_id = $1", [flu])).rows[0].n);

  it("K4: tạo việc chỉ sau khi Lead bấm, bấm hai lần không tạo trùng, hoàn tác được", async () => {
    const before = await count();
    const id = await card("tao_viec", { tasks: [1, 2, 3].map((i) => ({ title: `Bài ${i}`, assignee_id: member, due_at: "2026-12-23T17:00:00+07:00" })) });
    expect(await count()).toBe(before);
    await expect(apply(member, id)).rejects.toThrow(/Lead/);
    const batch = await apply(lead, id);
    expect(await count()).toBe(before + 3);
    await expect(apply(lead, id)).rejects.toThrow(/đã được xử lý/);
    const [ev] = (await db.query<{ via_ai: boolean }>("select via_ai from activity where batch_id = $1 limit 1", [batch])).rows;
    expect(ev.via_ai).toBe(true);
    await as(db, lead, "select undo_batch($1)", [batch]);
    expect(await count()).toBe(before);
  });
  it("một việc lỗi thì cả thẻ không tạo gì và vẫn bấm lại được", async () => {
    const before = await count();
    const id = await card("tao_viec", { tasks: [{ title: "Được" }, { title: "Hỏng", assignee_id: other }] });
    await expect(apply(lead, id)).rejects.toThrow();
    expect(await count()).toBe(before);
    await apply(lead, id, { tasks: [{ title: "Được" }] });
    expect(await count()).toBe(before + 1);
  });
  it("thẻ sửa việc: PIC không dùng thẻ để vượt quyền, hoàn tác trả đúng giá trị cũ", async () => {
    const id = await card("sua_viec", { task_id: task, changes: { due_at: "2027-01-05T17:00:00+07:00" } });
    await expect(apply(member, id)).rejects.toThrow(/Lead/);
    const old = await taskRow(task);
    const batch = await apply(lead, id);
    expect((await taskRow(task)).due_at).toBeTruthy();
    await expect(as(db, member, "select undo_batch($1)", [batch])).rejects.toThrow(/Không có gì/);
    await as(db, lead, "select undo_batch($1)", [batch]);
    expect((await taskRow(task)).due_at).toEqual(old.due_at);
  });
  it("quá 1 phút hoặc đã có người sửa tiếp thì không hoàn tác", async () => {
    const b1 = await apply(lead, await card("sua_viec", { task_id: task, changes: { priority: 1 } }));
    await as(db, member, "update tasks set next_step = 'đang viết' where id = $1", [task]);
    await expect(as(db, lead, "select undo_batch($1)", [b1])).rejects.toThrow(/sửa tiếp/);
    const b2 = await apply(lead, await card("sua_viec", { task_id: task, changes: { priority: 3 } }));
    await db.query("update activity set created_at = now() - interval '61 seconds' where batch_id = $1", [b2]);
    await expect(as(db, lead, "select undo_batch($1)", [b2])).rejects.toThrow(/quá 1 phút/);
  });
  it("người ngoài dự án không thấy và không bấm được thẻ", async () => {
    await expect(apply(other, await card("tao_viec", { tasks: [{ title: "x" }] }))).rejects.toThrow(/Không tìm thấy/);
  });
});

describe("Khung giờ chạy", () => {
  it("mỗi khung chỉ chạy một lần; lỗi thì chạy lại tối đa 3 lần", async () => {
    const claim = async () => (await db.query<{ c: boolean }>("select claim_slot('2026-12-22', '08:30') c")).rows[0].c;
    expect(await claim()).toBe(true);
    expect(await claim()).toBe(false);
    for (const want of [true, true, false]) {
      await db.query("update schedule_runs set status = 'loi'");
      expect(await claim()).toBe(want);
    }
    await expect(as(db, admin, "select claim_slot('2026-12-22', '11:00')")).rejects.toThrow(/permission denied/);
  });
});
