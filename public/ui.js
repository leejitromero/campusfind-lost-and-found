export const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const paths = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  search: "M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  plus: "M12 5v14 M5 12h14",
  shield: "M12 3l8 4v6c0 4-8 8-8 8S4 17 4 13V7z M8 12l3 3 5-6",
  chart: "M4 20h17 M6 16V9 M12 16V4 M18 16v-5",
  users:
    "M16 21v-3c0-3-3-4-6-4s-6 1-6 4v3 M10 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M17 4a4 4 0 0 1 0 7 M20 21v-3c0-2-1-3-3-4",
  layers: "M12 3l10 5-10 5L2 8z M2 12l10 5 10-5 M2 16l10 5 10-5",
  compare: "M4 4h6v16H4z M14 4h6v16h-6z",
  heart: "M20 5c-3-3-6-1-8 1-2-2-5-4-8-1s-2 6 0 8l8 8 8-8c2-2 3-5 0-8",
  menu: "M4 6h16 M4 12h16 M4 18h16",
  pin: "M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0 M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  clock: "M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  arrow: "M5 12h14 M14 7l5 5-5 5",
  box: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 5 9-5 M12 12v9",
  check: "M4 12l5 5L20 6",
  download: "M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5",
};
export const icon = (name) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.box}"/></svg>`;
export const badge = (status) =>
  `<span class="badge ${esc(status)}">${esc(status.replaceAll("_", " "))}</span>`;
export const dateLabel = (value) =>
  new Date(value + "T12:00:00Z").toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  });
export function art(category) {
  const drawings = {
    Electronics:
      '<path fill="#c8cbb9" d="M45 70V49a35 35 0 0 1 70 0v21h-9V49a26 26 0 0 0-52 0v21z"/><rect x="38" y="58" width="20" height="42" rx="8" fill="#5c6b61"/><rect x="102" y="58" width="20" height="42" rx="8" fill="#5c6b61"/>',
    "Wallets & cards":
      '<rect x="31" y="41" width="98" height="65" rx="9" fill="#aa7957" stroke="#815e48"/><path d="M34 48h89 M39 52v46h80" stroke="#d5ab80" stroke-dasharray="3 3"/><rect x="98" y="63" width="36" height="23" rx="5" fill="#916447"/><circle cx="109" cy="74" r="3" fill="#d8bb8e"/>',
    Keys: '<circle cx="64" cy="41" r="18" stroke="#a38c61" stroke-width="5"/><path d="M56 57v48h10v-9h9v-9H64V58" fill="#c4af7b" stroke="#a28e60"/><path d="M76 53l25 38 9-6-5-8 7-4-7-11-12 7-11-19" fill="#c8cbbf" stroke="#a1a99a"/>',
    Bags: '<path d="M65 35v-9c0-18 30-18 30 0v9" stroke="#a6ad94" stroke-width="6"/><rect x="40" y="32" width="80" height="84" rx="18" fill="#718572" stroke="#4f6757"/><path d="M48 49q32-22 64 0 M54 48v28 M106 48v28" stroke="#bdc5a6"/><rect x="54" y="77" width="52" height="27" rx="7" fill="#8f9e7b" stroke="#536e5a"/><path d="M59 84h42" stroke="#d2d4ad"/>',
    "Books & stationery":
      '<path d="M39 31l78 8-8 77-78-8z" fill="#cdb68e" stroke="#b19a72"/><path d="M48 33l-8 76" stroke="#6b7f6c" stroke-width="8"/><rect x="58" y="53" width="43" height="26" rx="3" fill="#f3eedc"/><path d="M66 61h25 M66 68h18" stroke="#acb7a4"/>',
    Clothing:
      '<path d="M55 33l-27 19 17 25 13-9v47h48V68l13 9 17-25-28-19-17-6q-10 21-20 0z" fill="#718899" stroke="#556e7c"/><path d="M81 42v73 M59 86l13 4 M104 86l-13 4" stroke="#b2c1c4"/>',
    Bottles:
      '<rect x="64" y="22" width="32" height="17" rx="4" fill="#c2b48b"/><path d="M64 38h32v11l10 13v45q-26 16-52 0V62l10-13z" fill="#7f9e9c" stroke="#577d7b"/><path d="M63 62v39 M66 45h26" stroke="#c3d7ca" stroke-width="3"/><rect x="62" y="73" width="36" height="20" rx="5" fill="#dae0c6"/>',
    Other:
      '<path d="M25 62a55 55 0 0 1 110 0q-14-13-28 0-14-13-27 0-14-13-28 0-14-13-27 0z" fill="#c3aa7d" stroke="#9d8a65"/><path d="M80 63v41q0 18 15 11" stroke="#6a7f69" stroke-width="5"/><path d="M80 14q-23 10-28 48 M80 14q23 10 27 48" stroke="#e5d3a8"/>',
  };
  return `<svg viewBox="0 0 160 140" role="img" aria-label="${esc(category)} illustration"><ellipse cx="80" cy="121" rx="47" ry="5" fill="#cbd0bd" opacity=".5"/>${drawings[category] || drawings.Other}</svg>`;
}
export const heroArt = () =>
  `<svg viewBox="0 0 270 200" aria-hidden="true"><circle cx="137" cy="103" r="79" fill="#d9ddc9" stroke="none"/><g transform="translate(53,6) rotate(-8 80 70)">${art("Bags").replace(/<svg[^>]*>|<\/svg>/g, "")}</g><rect x="27" y="128" width="77" height="48" rx="8" fill="#b77e57" stroke="#9d704e"/><path d="M33 136h65 M85 147h25v15H85z" stroke="#deba87" fill="#9f704f"/><circle cx="218" cy="137" r="15" stroke="#a39466" stroke-width="5"/><path d="M214 151v29h10v-8h7" stroke="#b8a775" stroke-width="6"/><path d="M219 44l5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2z" fill="#f1c797" stroke="none"/></svg>`;
export const empty = (title, body, button = "") =>
  `<div class="empty">${icon("box")}<h3>${esc(title)}</h3><p>${esc(body)}</p>${button}</div>`;
export const heading = (title, description, action = "") =>
  `<div class="page-heading"><div><p class="eyebrow">LOST & FOUND, TOGETHER</p><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
export const field = (label, name, type = "text", value = "", extra = "") =>
  `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}></div>`;
export const select = (label, name, options, value = "", placeholder = "") =>
  `<div class="field"><label for="${name}">${label}</label><select id="${name}" name="${name}">${placeholder ? `<option value="">${placeholder}</option>` : ""}${options.map((v) => `<option ${v === value ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>`;
export const area = (label, name, value = "", extra = "") =>
  `<div class="field full"><label for="${name}">${label}</label><textarea id="${name}" name="${name}" ${extra}>${esc(value)}</textarea></div>`;
export function card(item) {
  return `<article class="item-card"><div class="item-image">${item.image_url ? `<img src="${esc(item.image_url)}" alt="Photo of ${esc(item.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : art(item.category)}${badge(item.report_type)}</div><div class="item-body"><div class="item-category">${esc(item.category)}</div><h3>${esc(item.title)}</h3><p>${esc(item.description)}</p><div class="item-meta">${icon("pin")}${esc(item.location)}</div><div class="item-meta">${icon("clock")}${dateLabel(item.date_reported)}</div><div class="item-bottom">${badge(item.status)}<button class="text-button" data-action="detail" data-id="${item.id}">View item →</button></div></div></article>`;
}
