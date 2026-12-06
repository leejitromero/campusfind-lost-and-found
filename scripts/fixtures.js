import { openDatabase } from "../src/db/index.js";
import { hashPassword } from "../src/services/auth.js";
export const TEST_PASSWORD = "isolated-test-password";
const hash = await hashPassword(TEST_PASSWORD);
export async function fixture() {
  const db = await openDatabase({ filename: ":memory:" });
  for (const [i, role] of [
    "member",
    "member",
    "staff",
    "admin",
    "staff",
  ].entries())
    await db.run(
      "INSERT INTO users(name,email,password_hash,role,affiliation) VALUES(?,?,?,?,?)",
      [
        `Test Person ${i + 1}`,
        `person${i + 1}@unit.example`,
        hash,
        role,
        "student",
      ],
    );
  const users = await db.all("SELECT * FROM users ORDER BY id");
  return {
    db,
    member: users[0],
    other: users[1],
    staff: users[2],
    admin: users[3],
    secondStaff: users[4],
  };
}
export const report = (changes = {}) => ({
  report_type: "found",
  title: "Canvas backpack",
  category: "Bags",
  description: "A dark canvas backpack with a zipped front pocket.",
  location: "Main Library",
  date_reported: "2026-01-01",
  image_url: "",
  question_one: "What is written on the inside label?",
  question_two: "What was kept in the smaller pocket?",
  verification_notes: "Hidden identifying code is UNIT-PRIVATE-8294.",
  ...changes,
});
export const ownership = (changes = {}) => ({
  answer_one: "The inside label reads UNIT-PRIVATE-8294.",
  answer_two: "A folded green timetable in the front pocket.",
  proof: "I can show the original purchase photo at the campus office.",
  ...changes,
});
