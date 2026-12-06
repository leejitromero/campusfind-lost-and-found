import {
  scrypt as scryptCallback,
  randomBytes,
  timingSafeEqual,
  createHash,
  createHmac,
} from "node:crypto";
import { promisify } from "node:util";
import {
  fail,
  email,
  password,
  text,
  choice,
  ROLES,
} from "../utils/validation.js";
const scrypt = promisify(scryptCallback);
export async function hashPassword(value) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${(await scrypt(password(value), salt, 64)).toString("hex")}`;
}
export async function checkPassword(value, hash) {
  if (
    typeof value !== "string" ||
    value.length > 128 ||
    typeof hash !== "string"
  )
    return false;
  const [kind, salt, hex] = hash.split(":");
  if (kind !== "scrypt" || !salt || !hex) return false;
  const actual = await scrypt(value, salt, 64),
    expected = Buffer.from(hex, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
export const safeUser = (u) =>
  u
    ? Object.fromEntries(
        ["id", "name", "email", "role", "affiliation", "active"].map((k) => [
          k,
          u[k],
        ]),
      )
    : null;
export const tokenHash = (value) =>
  createHash("sha256").update(value).digest("hex");
export const csrf = (token, secret) =>
  createHmac("sha256", secret).update(token).digest("hex");
export async function createUser(db, data, allowRole = false) {
  const name = text(data.name, "Full name", 3, 100),
    address = email(data.email),
    hash = await hashPassword(data.password);
  const role = allowRole ? choice(data.role, ROLES, "role") : "member",
    affiliation = choice(
      data.affiliation ?? "student",
      ["student", "faculty", "office"],
      "affiliation",
    );
  const r = await db.run(
    "INSERT INTO users(name,email,password_hash,role,affiliation) VALUES(?,?,?,?,?)",
    [name, address, hash, role, affiliation],
  );
  return safeUser(await db.get("SELECT * FROM users WHERE id=?", [r.id]));
}
export async function authenticate(db, data) {
  const address = email(data.email),
    user = await db.get("SELECT * FROM users WHERE email=?", [address]);
  const valid = await checkPassword(data.password, user?.password_hash);
  fail(!user || !valid || !user.active, 401, "Email or password is incorrect.");
  return safeUser(user);
}
export async function createSession(db, userId) {
  const token = randomBytes(32).toString("hex");
  await db.run("DELETE FROM sessions WHERE expires_at<?", [Date.now()]);
  await db.run(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)",
    [tokenHash(token), userId, Date.now() + 8 * 3600000],
  );
  return token;
}
