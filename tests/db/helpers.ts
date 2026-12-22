import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "../..");

export async function freshDb() {
  const db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  const dir = join(root, "supabase/migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));
  return db;
}

export type Db = Awaited<ReturnType<typeof freshDb>>;

/** Chạy câu lệnh với đúng quyền của một người đã đăng nhập (như gọi thẳng API). */
export async function as<T = Record<string, unknown>>(
  db: Db, uid: string | null, sql: string, params: unknown[] = [],
): Promise<T[]> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
    await tx.exec(`set local role ${uid ? "authenticated" : "anon"}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}

export async function login(db: Db, email: string, provider = "google", name = "Tên Google") {
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_app_meta_data, raw_user_meta_data)
     values ($1, $2, $3) returning id`,
    [email, { provider }, { full_name: name }],
  );
  return rows[0].id;
}
