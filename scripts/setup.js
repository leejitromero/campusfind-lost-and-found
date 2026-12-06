import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { randomBytes, randomInt } from "node:crypto";
if (!process.env.VERCEL && process.env.NODE_ENV !== "production") {
  await mkdir("instance", { recursive: true });
  try {
    await access(".env");
  } catch {
    const password = `Campus${randomInt(1000, 9999)}!`;
    const template = await readFile(".env.example", "utf8");
    await writeFile(
      ".env",
      template
        .replace(
          "SESSION_SECRET=",
          `SESSION_SECRET=${randomBytes(32).toString("hex")}`,
        )
        .replace("ADMIN_PASSWORD=", `ADMIN_PASSWORD=${password}`),
      { flag: "wx" },
    );
    await writeFile(
      "instance/admin-credentials.txt",
      `admin@campus.local\n${password}\n`,
      { flag: "wx" },
    );
    console.log(
      "Local configuration ready. Private admin credentials: instance/admin-credentials.txt",
    );
  }
}
