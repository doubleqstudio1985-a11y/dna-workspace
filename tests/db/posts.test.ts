import { beforeAll, describe, expect, it } from "vitest";
import { as, freshDb, login, type Db } from "./helpers";

let db: Db;
let admin: string, lead: string, member: string, other: string, out: string, pid: string, pid2: string;

beforeAll(async () => {
  db = await freshDb();
  const p = await db.query<{ id: string }>("insert into projects (name) values ('A'), ('B') returning id");
  [pid, pid2] = p.rows.map((r) => r.id);
  for (const [e, r] of [["admin", "quan_tri"], ["lead", "thanh_vien"], ["duyen", "thanh_vien"], ["linh", "thanh_vien"], ["ngoai", "thanh_vien"]])
    await db.query("insert into invites (email, role) values ($1, $2)", [`${e}@dna.vn`, r]);
  for (const [e, r] of [["lead", "lead"], ["duyen", "thanh_vien"], ["linh", "thanh_vien"]])
    await db.query("insert into invite_projects select id, $1, $2 from invites where email = $3", [pid, r, `${e}@dna.vn`]);
  await db.query("insert into invite_projects select id, $1, 'lead' from invites where email = 'ngoai@dna.vn'", [pid2]);
  admin = await login(db, "admin@dna.vn"); lead = await login(db, "lead@dna.vn"); member = await login(db, "duyen@dna.vn");
  other = await login(db, "linh@dna.vn"); out = await login(db, "ngoai@dna.vn");
});

const make = async (who: string, v: Record<string, unknown> = {}) => {
  const f = { project_id: pid, source: "dna", author_name: "DNA", channel: "Facebook", title: "Bài", caption: "Nội dung", ...v };
  const k = Object.keys(f);
  return (await as<{ id: string }>(db, who, `insert into posts (${k}) values (${k.map((_, i) => `$${i + 1}`)}) returning id`, Object.values(f)))[0].id;
};
const set = (who: string, id: string, sql: string, p: unknown[] = []) => as(db, who, `update posts set ${sql} where id = '${id}' returning *`, p);
const get = async (id: string) => (await db.query<Record<string, unknown>>("select * from posts where id = $1", [id])).rows[0];
const to = async (id: string, ...steps: string[]) => { for (const s of steps) await set(lead, id, `status = '${s}'`); };

describe("Bài đăng: ai làm được gì", () => {
  it("người ngoài dự án không thấy, không tạo, không sửa", async () => {
    const id = await make(member);
    expect(await as(db, out, "select id from posts")).toHaveLength(0);
    expect(await as(db, out, "select id from campaigns")).toHaveLength(0);
    expect(await set(out, id, "title = 'x'")).toHaveLength(0);
    await expect(make(out)).rejects.toThrow(/chưa ở trong dự án/);
    await expect(as(db, null, "select * from posts")).rejects.toThrow(/permission denied/);
  });
  it("Thành viên soạn bài của mình, không giao cho người khác, không sửa bài người khác", async () => {
    const id = await make(member, { status: "da_duyet", approved_at: "2026-01-01" });
    expect(await get(id)).toMatchObject({ status: "nhap", assignee_id: member, created_by: member, approved_at: null });
    await expect(make(member, { assignee_id: other })).rejects.toThrow(/Chỉ Lead/);
    expect(await set(other, id, "title = 'x'")).toHaveLength(0);
    await expect(set(member, id, "assignee_id = $1", [other])).rejects.toThrow(/Chỉ Lead/);
    await expect(make(lead, { assignee_id: out })).rejects.toThrow(/chưa ở trong dự án/);
  });
  it("Thành viên không tự duyệt, tự trả sửa hay tự ghi kết quả soát", async () => {
    const id = await make(member);
    await set(member, id, "status = 'cho_duyet'");
    for (const s of ["da_duyet", "can_sua"]) await expect(set(member, id, `status = '${s}'`)).rejects.toThrow(/Chỉ Lead/);
    await expect(set(member, id, "review = '{}'")).rejects.toThrow(/máy chủ/);
    await expect(set(lead, id, "approved_by = $1", [lead])).rejects.toThrow(/máy chủ/);
    await expect(set(member, id, "status = 'da_dang'")).rejects.toThrow(/Chỉ Lead|Không chuyển/);
  });
  it("chỉ Lead quản campaign; bài không gắn được campaign của dự án khác", async () => {
    await expect(as(db, member, "insert into campaigns (project_id, name) values ($1, 'C')", [pid])).rejects.toThrow(/row-level/);
    const c = (await as<{ id: string }>(db, lead, "insert into campaigns (project_id, name) values ($1, 'C') returning id", [pid]))[0].id;
    const c2 = (await as<{ id: string }>(db, out, "insert into campaigns (project_id, name) values ($1, 'C2') returning id", [pid2]))[0].id;
    const id = await make(member, { campaign_id: c });
    await expect(set(member, id, "campaign_id = $1", [c2])).rejects.toThrow(/foreign key/);
    await as(db, lead, "delete from campaigns where id = $1", [c]);
    expect(await get(id)).toMatchObject({ campaign_id: null, project_id: pid });
  });
  it("Thành viên chỉ xoá được bản nháp do mình tạo", async () => {
    const id = await make(member);
    expect(await as(db, other, "delete from posts where id = $1 returning id", [id])).toHaveLength(0);
    await set(member, id, "status = 'cho_duyet'");
    expect(await as(db, member, "delete from posts where id = $1 returning id", [id])).toHaveLength(0);
    expect(await as(db, lead, "delete from posts where id = $1 returning id", [id])).toHaveLength(1);
  });
});

describe("Bài đăng: quy trình duyệt", () => {
  it("bài trống không gửi duyệt được", async () => {
    const id = await make(member, { caption: " " });
    await expect(set(member, id, "status = 'cho_duyet'")).rejects.toThrow(/chưa có nội dung/);
  });
  it("bài cần khách duyệt không bỏ qua được bước khách", async () => {
    const id = await make(lead, { needs_client: true });
    await to(id, "cho_duyet");
    await expect(set(lead, id, "status = 'da_duyet'")).rejects.toThrow(/Không chuyển/);
    await to(id, "cho_khach");
    expect(await get(id)).toMatchObject({ approved_by: lead, client_ok_at: null });
    await expect(set(lead, id, "status = 'da_dang'")).rejects.toThrow(/Không chuyển/);
    await set(lead, id, "status = 'da_duyet', client_note = 'Chị Mai duyệt'");
    expect((await get(id)).client_ok_at).not.toBeNull();
  });
  it("trả sửa phải có góp ý", async () => {
    const id = await make(member);
    await to(id, "cho_duyet");
    await expect(to(id, "can_sua")).rejects.toThrow(/góp ý/);
    await set(lead, id, "status = 'can_sua', feedback = 'Bớt chữ'");
    await set(member, id, "caption = 'Gọn', status = 'cho_duyet'");
    expect(await get(id)).toMatchObject({ status: "cho_duyet", caption: "Gọn" });
  });
  it("sửa nội dung sau khi duyệt: Thành viên bị chặn, Lead sửa thì phải duyệt lại", async () => {
    const id = await make(member);
    await to(id, "cho_duyet", "da_duyet");
    await expect(set(member, id, "caption = 'Lén'")).rejects.toThrow(/nhờ Lead mở lại/);
    await expect(set(member, id, "publish_at = now()")).rejects.toThrow(/nhờ Lead mở lại/);
    await set(lead, id, "publish_at = now()");
    expect((await get(id)).status).toBe("da_duyet");
    await set(lead, id, "caption = 'Bản mới'");
    expect(await get(id)).toMatchObject({ status: "cho_duyet", approved_at: null });
    await expect(set(lead, id, "status = 'da_duyet', caption = 'Kèm'")).rejects.toThrow(/Lưu nội dung trước/);
  });
  it("đổi yêu cầu khách duyệt sau khi đã duyệt thì bài đi đúng bước", async () => {
    const id = await make(lead);
    await to(id, "cho_duyet", "da_duyet");
    await set(lead, id, "needs_client = true");
    expect((await get(id)).status).toBe("cho_khach");
    await set(lead, id, "needs_client = false");
    expect(await get(id)).toMatchObject({ status: "da_duyet", client_ok_at: null });
  });
  it("tạm dừng chặn đăng; đăng rồi thì khoá nội dung", async () => {
    const id = await make(member);
    await to(id, "cho_duyet", "da_duyet");
    await expect(set(member, id, "hold_reason = 'x'")).rejects.toThrow(/Chỉ Lead/);
    await set(lead, id, "hold_reason = 'Chờ xử lý crisis'");
    await expect(set(member, id, "status = 'da_dang'")).rejects.toThrow(/tạm dừng/);
    await set(lead, id, "hold_reason = ''");
    await set(member, id, "status = 'da_dang', posted_url = 'https://fb.com/1'");
    expect((await get(id)).posted_at).not.toBeNull();
    await expect(set(lead, id, "caption = 'x'")).rejects.toThrow(/đã đăng/);
  });
  it("kết quả soát bị bỏ khi nội dung đổi, giữ khi chỉ đổi giờ", async () => {
    const id = await make(member);
    await db.query("update posts set review = '{\"a\":1}' where id = $1", [id]);
    await set(member, id, "publish_at = now()");
    expect((await get(id)).review).not.toBeNull();
    await set(member, id, "caption = 'khác'");
    expect((await get(id)).review).toBeNull();
  });
  it("ảnh phải nằm trong thư mục của chính bài đó", async () => {
    const id = await make(member), u = "11111111-1111-1111-1111-111111111111";
    await set(member, id, "images = $1", [[`${pid}/${id}/${u}.jpg`]]);
    for (const bad of [`${pid2}/${id}/${u}.jpg`, `${pid}/${id}/../${u}.jpg`, `${pid}/${id}/${u}.svg`])
      await expect(set(member, id, "images = $1", [[bad]])).rejects.toThrow(/ảnh không hợp lệ/);
  });
});

describe("Bài đăng: hoàn tác và thẻ AI", () => {
  const batch = async (id: string) => (await db.query<{ batch_id: string }>("select batch_id from activity where post_id = $1 order by id desc limit 1", [id])).rows[0].batch_id;
  it("hoàn tác duyệt; người khác không hoàn tác thay; sửa tiếp rồi thì thôi", async () => {
    const id = await make(member);
    await to(id, "cho_duyet", "da_duyet");
    const b = await batch(id);
    await expect(as(db, member, "select undo_batch($1)", [b])).rejects.toThrow(/Không có gì/);
    await as(db, lead, "select undo_batch($1)", [b]);
    expect(await get(id)).toMatchObject({ status: "cho_duyet", approved_by: null });
    await to(id, "da_duyet");
    const b2 = await batch(id);
    await set(lead, id, "title = 'Đổi'");
    await expect(as(db, lead, "select undo_batch($1)", [b2])).rejects.toThrow(/sửa tiếp/);
  });
  it("thẻ tạo bài: Thành viên bấm được cho mình, không bấm thẻ người khác, hoàn tác được", async () => {
    const m = (await db.query<{ id: string }>("insert into assistant_messages (user_id, kind, body) values ($1, 'ai', 'x') returning id", [member])).rows[0].id;
    const posts = [1, 2].map((i) => ({ source: "khach", author_name: "Trà", channel: "Facebook", title: `Thẻ ${i}`, needs_client: true }));
    const p = (await db.query<{ id: string }>("insert into proposals (project_id, owner_id, assistant_message_id, kind, payload) values ($1, $2, $3, 'tao_bai', $4) returning id", [pid, member, m, { posts }])).rows[0].id;
    await expect(as(db, admin, "select apply_posts($1)", [p])).rejects.toThrow(/Không tìm thấy/);
    const b = (await as<{ apply_posts: string }>(db, member, "select apply_posts($1)", [p]))[0].apply_posts;
    const made = () => db.query("select 1 from posts where title like 'Thẻ %' and assignee_id = $1 and needs_client", [member]);
    expect((await made()).rows).toHaveLength(2);
    await expect(as(db, member, "select apply_posts($1)", [p])).rejects.toThrow(/đã được xử lý/);
    await as(db, member, "select undo_batch($1)", [b]);
    expect((await made()).rows).toHaveLength(0);
  });
  it("người rời dự án thì bài đang mở của họ thành chưa giao", async () => {
    const id = await make(lead, { assignee_id: other });
    await as(db, lead, "delete from project_members where project_id = $1 and user_id = $2", [pid, other]);
    expect((await get(id)).assignee_id).toBeNull();
  });
});
