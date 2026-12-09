import { readFile, writeFile, mkdir } from "node:fs/promises";
import { randomInt } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { hashPassword } from "../services/auth.js";
import { CATEGORIES, LOCATIONS, today } from "../utils/validation.js";
const first = [
  "Adrian",
  "Beatrice",
  "Carlo",
  "Danica",
  "Emmanuel",
  "Faith",
  "Gabriel",
  "Hannah",
  "Ivan",
  "Julia",
  "Kevin",
  "Lara",
  "Marco",
  "Nina",
  "Oliver",
  "Patricia",
  "Rafael",
  "Samantha",
  "Tristan",
  "Vanessa",
];
const last = [
  "Santos",
  "Dela Cruz",
  "Mendoza",
  "Reyes",
  "Garcia",
  "Ramos",
  "Flores",
  "Torres",
  "Bautista",
  "Aquino",
  "Castillo",
  "Navarro",
  "Villanueva",
  "Mercado",
  "Santiago",
  "Gonzales",
  "Lim",
  "Diaz",
  "Rivera",
  "Soriano",
];
const examples = [
  [
    "Wireless headphones",
    "Electronics",
    "A pair of dark over-ear headphones in a hard case.",
  ],
  [
    "Leather card holder",
    "Wallets & cards",
    "A compact brown card holder with a snap closure.",
  ],
  [
    "House keys",
    "Keys",
    "A small ring with two silver keys and a fabric strap.",
  ],
  ["Canvas backpack", "Bags", "A dark canvas backpack with a front pocket."],
  [
    "Lecture notebook",
    "Books & stationery",
    "A spiral notebook with handwritten lecture notes.",
  ],
  ["Zip-up jacket", "Clothing", "A plain navy jacket with zipped pockets."],
  [
    "Insulated bottle",
    "Bottles",
    "A reusable blue bottle with a carrying loop.",
  ],
  [
    "Foldable umbrella",
    "Other",
    "A compact umbrella in a matching fabric sleeve.",
  ],
];
// User-provided pictures are attached only to these history-free fictional samples.
export const PHOTO_SAMPLES = [
  {
    "index": 20,
    "code": "CF-S0021",
    "title": "White helmet with red graphics",
    "category": "Other",
    "description": "A white helmet with red graphics and dark trim.",
    "image_url": "/photos/lost-helmet.webp"
  },
  {
    "index": 21,
    "code": "CF-S0022",
    "title": "Pink handheld fan",
    "category": "Electronics",
    "description": "A pink handheld fan with a matching wrist strap and round front grille.",
    "image_url": "/photos/lost-fan.png"
  },
  {
    "index": 22,
    "code": "CF-S0023",
    "title": "Lavender insulated tumbler",
    "category": "Bottles",
    "description": "A lavender-to-white insulated tumbler with a carry handle and a clear lid.",
    "image_url": "/photos/lost-tumbler.png"
  },
  {
    "index": 23,
    "code": "CF-S0024",
    "title": "Purple umbrella",
    "category": "Other",
    "description": "A folded purple umbrella with a curved black handle.",
    "image_url": "/photos/lost-umbrella.png"
  },
  {
    "index": 25,
    "code": "CF-S0026",
    "title": "Black bifold wallet",
    "category": "Wallets & cards",
    "description": "A black folding wallet with a smooth exterior and cards visible along the inner edge.",
    "image_url": "/photos/lost-wallet.png"
  },
  {
    "index": 27,
    "code": "CF-S0028",
    "title": "Brown travel bag",
    "category": "Bags",
    "description": "A brown leather-look travel bag with handles and a shoulder strap.",
    "image_url": "/photos/lost_bag.jpg"
  }
];
const daysAgo = (days) => {
  const date = new Date(today() + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};
export async function seedSamples(db, passwords) {
  if (await db.get("SELECT name FROM migrations WHERE name='samples-v2'"))
    return false;
  const hashes = Object.fromEntries(
    await Promise.all(
      Object.entries(passwords).map(async ([role, p]) => [
        role,
        await hashPassword(p),
      ]),
    ),
  );
  await db.transaction(async (tx) => {
    if (await tx.get("SELECT name FROM migrations WHERE name='samples-v2'"))
      return;
    const users = { member: [], staff: [], admin: [] };
    for (const [index, role] of ["member", "staff", "admin"].entries())
      for (let i = 0; i < 20; i++) {
        const name = `${first[(i + index * 3) % 20]} ${String.fromCharCode(65 + index)}. ${last[(i + index * 7) % 20]}`;
        const r = await tx.run(
          "INSERT INTO users(name,email,password_hash,role,affiliation) VALUES(?,?,?,?,?)",
          [
            name,
            `${role}${String(i + 1).padStart(2, "0")}@campus.example`,
            hashes[role],
            role,
            role === "member"
              ? i % 5 === 0
                ? "faculty"
                : "student"
              : "office",
          ],
        );
        users[role].push(r.id);
      }
    const items = [];
    for (let i = 0; i < 40; i++) {
      const photo = PHOTO_SAMPLES.find((entry) => entry.index === i);
      const [title, category, description, image_url = ""] = photo
        ? [photo.title, photo.category, photo.description, photo.image_url]
        : examples[i % 8],
        kind = i < 32 ? "found" : "lost";
      const r = await tx.run(
        "INSERT INTO items(code,report_type,title,category,description,location,date_reported,image_url,question_one,question_two,verification_notes,reporter_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        [
          `CF-S${String(i + 1).padStart(4, "0")}`,
          kind,
          title,
          category,
          description,
          LOCATIONS[i % LOCATIONS.length],
          daysAgo(i * 2 + 1),
          image_url,
          kind === "found"
            ? "What identifying mark or detail can you describe?"
            : "",
          kind === "found" ? "What was kept with or inside this item?" : "",
          kind === "found"
            ? `Fictional custody note: inside label reads Sample ${i + 1}; checked at the campus office.`
            : "",
          users.staff[i % 20],
        ],
      );
      items.push(r.id);
    }
    for (let i = 0; i < 20; i++) {
      const status =
        i < 4
          ? "approved"
          : i < 8
            ? "returned"
            : i < 12
              ? "rejected"
              : "pending";
      await tx.run(
        `INSERT INTO claims(item_id,claimant_id,answer_one,answer_two,proof,status,decision_note,reviewed_by,reviewed_at,returned_by,returned_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        [
          items[i],
          users.member[i],
          `The inside label reads Sample ${i + 1}.`,
          "There is a small folded timetable inside.",
          "Fictional ownership statement for classroom presentation only.",
          status,
          status === "pending"
            ? ""
            : status === "rejected"
              ? "Identifying details did not match the custody notes."
              : "Ownership details checked against the custody record.",
          status === "pending" ? null : users.staff[(i + 1) % 20],
          status === "pending" ? null : new Date().toISOString(),
          status === "returned" ? users.staff[(i + 1) % 20] : null,
          status === "returned" ? new Date().toISOString() : null,
        ],
      );
      if (["approved", "returned"].includes(status))
        await tx.run("UPDATE items SET status=? WHERE id=?", [
          status === "approved" ? "reserved" : "returned",
          items[i],
        ]);
    }
    await tx.run("INSERT INTO migrations(name) VALUES('samples-v2')");
  });
  return true;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { createApp } = await import("../app.js");
  const app = await createApp(),
    db = app.locals.db;
  try {
    const file = "instance/sample-credentials.json";
    let passwords;
    try {
      passwords = JSON.parse(await readFile(file, "utf8"));
    } catch {
      if (await db.get("SELECT name FROM migrations WHERE name='samples-v2'"))
        throw new Error(
          "Samples already exist. Use the original private account file; passwords are not reset automatically.",
        );
      await mkdir("instance", { recursive: true });
      passwords = Object.fromEntries(
        ["member", "staff", "admin"].map((r) => [
          r,
          `Campus${randomInt(1000, 9999)}!`,
        ]),
      );
      await writeFile(file, JSON.stringify(passwords, null, 2) + "\n", {
        flag: "wx",
      });
    }
    console.log(
      (await seedSamples(db, passwords))
        ? "Fictional samples added once."
        : "Samples already present; no records were changed.",
    );
    for (const table of ["users", "items", "claims"])
      console.log(table, await db.get("SELECT COUNT(*) count FROM " + table));
    console.log(
      "Private passwords: instance/sample-credentials.json. Original owner credentials are unchanged.",
    );
  } finally {
    await db.close();
  }
}
