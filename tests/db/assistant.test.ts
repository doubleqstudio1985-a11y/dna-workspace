import { beforeAll, describe, expect, it } from "vitest";
import { as, freshDb, login, type Db } from "./helpers";

let db: Db;
let admin: string, lead: string, member: string, pid: string;

beforeAll(async () => {
  db = await freshDb();
  pid = (await db.query<{ id: string }>("insert into projects (name) values ('Dự án Mẫu') returning id")).rows[0].id;
  for (const [e, r] of [["admin@dna.vn", "quan_tri"], ["lead@dna.vn", "thanh_vien"], ["duyen@dna.vn", "thanh_vien"]])
    await db.query("insert into invites (email, full_name, role) values ($1, '', $2)", [e, r]);
  await db.query("insert into invite_projects select id, $1, 'lead' from invites where email = 'lead@dna.vn'", [pid]);
  await db.query("insert into invite_projects select id, $1, 'thanh_vien' from invites where email = 'duyen@dna.vn'", [pid]);
  admin = await login(db, "admin@dna.vn");
  lead = await login(db, "lead@dna.vn");
  member = await login(db, "duyen@dna.vn");
});

const card = async (owner: string, kind: string, payload: object) => {
  const m = (await db.query<{ id: string }>("insert into assistant_messages (user_id, kind, body) values ($1, 'ai', 'x') returning id", [owner])).rows[0].id;
  return (await db.query<{ id: string }>(
    "insert into proposals (project_id, owner_id, assistant_message_id, kind, payload) values ($1, $2, $3, $4, $5) returning id",
    [kind === "tao_du_an" ? null : pid, owner, m, kind, payload],
  )).rows[0].id;
};
const count = async (sql: string) => (await db.query(sql)).rows.length;

describe("Chat riêng với AI", () => {
  it("chỉ chủ nhân đọc được, Quản trị cũng không; không ai tự ghi qua API", async () => {
    await card(lead, "tao_viec", { tasks: [{ title: "Riêng" }] });
    for (const t of ["assistant_messages", "proposals"]) {
      expect(await as(db, lead, `select id from ${t}`)).toHaveLength(1);
      expect(await as(db, admin, `select id from ${t}`)).toHaveLength(0);
      expect(await as(db, member, `select id from ${t}`)).toHaveLength(0);
    }
    await expect(as(db, lead, "insert into assistant_messages (user_id, kind, body) values ($1, 'ai', 'giả')", [lead])).rejects.toThrow(/permission denied/);
    await expect(as(db, null, "select * from assistant_messages")).rejects.toThrow(/permission denied/);
  });
  it("thẻ của người khác thì Quản trị cũng không bấm hay bỏ qua được", async () => {
    const id = await card(lead, "tao_viec", { tasks: [{ title: "Riêng 2" }] });
    await expect(as(db, admin, "select apply_proposal($1)", [id])).rejects.toThrow(/Không tìm thấy/);
    await expect(as(db, admin, "select dismiss_proposal($1)", [id])).rejects.toThrow(/Không tìm thấy/);
    await as(db, lead, "select apply_proposal($1)", [id]);
    expect(await count("select 1 from tasks where title = 'Riêng 2'")).toBe(1);
  });
  it("Thành viên không tạo được việc qua chat riêng nhưng bỏ qua được thẻ của mình", async () => {
    const id = await card(member, "tao_viec", { tasks: [{ title: "Lách" }] });
    await expect(as(db, member, "select apply_proposal($1)", [id])).rejects.toThrow(/Chỉ Lead/);
    await as(db, member, "select dismiss_proposal($1)", [id]);
    expect(await count("select 1 from tasks where title = 'Lách'")).toBe(0);
  });
  it("chỉ Quản trị tạo được dự án từ thẻ, bấm hai lần không tạo trùng", async () => {
    const no = await card(lead, "tao_du_an", { name: "Lén" });
    await expect(as(db, lead, "select apply_project($1, 'Lén', '')", [no])).rejects.toThrow(/Chỉ Quản trị/);
    const id = await card(admin, "tao_du_an", { name: "Tết" });
    await as(db, admin, "select apply_project($1, 'Tết Sum Vầy', 'Khách A')", [id]);
    await expect(as(db, admin, "select apply_project($1, 'Tết Sum Vầy', '')", [id])).rejects.toThrow(/đã được xử lý/);
    expect((await db.query("select name, client from projects where id = $1", [id])).rows).toEqual([{ name: "Tết Sum Vầy", client: "Khách A" }]);
    expect((await db.query("select user_id, role from project_members where project_id = $1", [id])).rows).toEqual([{ user_id: admin, role: "lead" }]);
  });
  it("người bị khoá tài khoản mất quyền đọc và bấm thẻ", async () => {
    const id = await card(lead, "sua_viec", { task_id: pid, changes: {} });
    await db.query("update profiles set active = false where id = $1", [lead]);
    expect(await as(db, lead, "select id from assistant_messages")).toHaveLength(0);
    await expect(as(db, lead, "select dismiss_proposal($1)", [id])).rejects.toThrow(/Không tìm thấy/);
    await db.query("update profiles set active = true where id = $1", [lead]);
  });
});
