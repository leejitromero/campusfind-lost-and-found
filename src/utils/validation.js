export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (condition, status, message) => {
  if (condition) throw new AppError(status, message);
};
export function text(value, label, min = 1, max = 200) {
  fail(typeof value !== "string", 400, `${label} must be text.`);
  const result = value.trim();
  fail(
    result.length < min || result.length > max,
    400,
    `${label} must contain ${min}–${max} characters.`,
  );
  fail(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(result),
    400,
    `${label} contains invalid control characters.`,
  );
  return result;
}
export function choice(value, values, label) {
  fail(!values.includes(value), 400, `Choose a valid ${label}.`);
  return value;
}
export function id(value) {
  fail(!/^[1-9]\d{0,9}$/.test(String(value)), 400, "Invalid record ID.");
  return Number(value);
}
export function today() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function date(value, label = "Date", cutoff = today()) {
  fail(
    typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value + "T00:00:00Z")) ||
      new Date(value + "T00:00:00Z").toISOString().slice(0, 10) !== value ||
      value < "2000-01-01" ||
      value > cutoff,
    400,
    `${label} must be a valid date from 2000 through ${cutoff}.`,
  );
  return value;
}
export function email(value) {
  const v = text(value, "Email", 5, 150).toLowerCase();
  fail(
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
    400,
    "Enter a valid email address.",
  );
  return v;
}
export function password(value) {
  fail(
    typeof value !== "string" || value.length < 10 || value.length > 128,
    400,
    "Password must contain 10–128 characters.",
  );
  return value;
}
export const CATEGORIES = [
  "Electronics",
  "Wallets & cards",
  "Keys",
  "Bags",
  "Books & stationery",
  "Clothing",
  "Bottles",
  "Other",
];
export const LOCATIONS = [
  "Main Library",
  "Student Center",
  "Computer Laboratory",
  "Cafeteria",
  "Gymnasium",
  "Administration Office",
  "Science Building",
  "Campus Grounds",
];
export const ROLES = ["member", "staff", "admin"];
const bundledPhotos = new Set([
  "/photos/lost-helmet.webp",
  "/photos/lost-fan.png",
  "/photos/lost-tumbler.png",
  "/photos/lost-umbrella.png",
  "/photos/lost-wallet.png",
  "/photos/lost_bag.jpg"
]);
export function itemFields(data) {
  const report_type = choice(
    data.report_type,
    ["found", "lost"],
    "report type",
  );
  const image_url =
    typeof data.image_url === "string" ? data.image_url.trim() : "";
  fail(
    image_url.length > 500 ||
      (image_url && !bundledPhotos.has(image_url) && !/^\/media\/items\/[a-f0-9-]{36}\.jpg$/.test(image_url) && !/^https:\/\/[a-z0-9.-]+(?:\/[\S]*)?$/i.test(image_url)),
    400,
    "Photo URL must be an HTTPS link or this report's existing photo (up to 500 characters).",
  );
  return {
    report_type,
    title: text(data.title, "Item title", 3, 100),
    category: choice(data.category, CATEGORIES, "category"),
    description: text(data.description, "Public description", 10, 700),
    location: choice(data.location, LOCATIONS, "campus location"),
    date_reported: date(data.date_reported, "Found/lost date"),
    image_url,
    question_one:
      report_type === "found"
        ? text(data.question_one, "Ownership question 1", 8, 180)
        : "",
    question_two:
      report_type === "found"
        ? text(data.question_two, "Ownership question 2", 8, 180)
        : "",
    verification_notes:
      report_type === "found"
        ? text(data.verification_notes, "Private verification notes", 10, 700)
        : "",
  };
}
export function claimFields(data) {
  return {
    answer_one: text(data.answer_one, "Answer 1", 8, 600),
    answer_two: text(data.answer_two, "Answer 2", 8, 600),
    proof: text(data.proof, "Additional ownership details", 15, 1000),
  };
}
export function ageDays(foundDate, cutoff) {
  date(foundDate, "Found date", cutoff);
  return Math.floor(
    (Date.parse(cutoff + "T00:00:00Z") - Date.parse(foundDate + "T00:00:00Z")) /
      86400000,
  );
}
export function aging(rows, cutoff = today(), minimum = 0) {
  date(cutoff, "Report cutoff");
  fail(
    !Number.isInteger(minimum) || minimum < 0 || minimum > 3650,
    400,
    "Minimum age must be a whole number from 0 to 3650.",
  );
  const data = rows
    .filter(
      (r) =>
        r.report_type === "found" &&
        r.status === "open" &&
        r.date_reported <= cutoff,
    )
    .map((r) => ({ ...r, days_unclaimed: ageDays(r.date_reported, cutoff) }))
    .filter((r) => r.days_unclaimed >= minimum)
    .sort((a, b) => b.days_unclaimed - a.days_unclaimed || a.id - b.id);
  const buckets = {
    "0–7 days": 0,
    "8–30 days": 0,
    "31–60 days": 0,
    "61+ days": 0,
  };
  data.forEach((r) => {
    const key =
      r.days_unclaimed <= 7
        ? "0–7 days"
        : r.days_unclaimed <= 30
          ? "8–30 days"
          : r.days_unclaimed <= 60
            ? "31–60 days"
            : "61+ days";
    buckets[key]++;
  });
  return { data, cutoff, minimum, total: data.length, buckets };
}
export function csv(rows, columns) {
  const cell = (value) => {
    let v = String(value ?? "");
    if (/^[\s]*[=+@\-\t\r]/.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  };
  return [
    columns.map(cell).join(","),
    ...rows.map((row) => columns.map((k) => cell(row[k])).join(",")),
  ].join("\r\n");
}
