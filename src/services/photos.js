import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { fail, AppError } from "../utils/validation.js";

// Small, normalized photos live in the same persistent database as their item.
// Text base64 works identically with Node SQLite and the remote Turso adapter.
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_STORED_BYTES = 256 * 1024;
const photoPath = /^\/media\/items\/[a-f0-9-]{36}\.jpg$/;
export const isStoredPhoto = (value) => photoPath.test(value);

export async function preparePhoto(data) {
  if (data === undefined) return null;
  fail(!data || typeof data !== "object" || typeof data.base64 !== "string", 400,
    "Choose a JPEG, PNG or WebP photo.");
  const encoded = data.base64;
  fail(encoded.length > 4 * Math.ceil(MAX_UPLOAD_BYTES / 3), 413, "Photo is too large. Choose a smaller image.");
  fail(!encoded.length || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded),
    400, "Photo data is invalid.");
  const input = Buffer.from(encoded, "base64");
  fail(input.length > MAX_UPLOAD_BYTES, 413, "Photo is too large. Choose a smaller image.");
  const jpeg = input.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const png = input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = input.toString("ascii", 0, 4) === "RIFF" && input.toString("ascii", 8, 12) === "WEBP";
  fail(!jpeg && !png && !webp, 400, "Choose a valid JPEG, PNG or WebP photo.");
  try {
    const options = { limitInputPixels: 20000000, failOn: "warning" };
    const metadata = await sharp(input, options).metadata();
    fail(!["jpeg", "png", "webp"].includes(metadata.format) || (metadata.pages || 1) !== 1,
      400, "Choose a still JPEG, PNG or WebP photo; animated images are not supported.");
    let bytes;
    for (const size of [1280, 960, 640]) {
      bytes = await sharp(input, options).rotate().resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
      if (bytes.length <= MAX_STORED_BYTES) break;
    }
    fail(bytes.length > MAX_STORED_BYTES, 400, "Photo is too detailed. Choose a smaller photo.");
    // Re-encoding strips EXIF (including location), original names and other metadata.
    return { id: randomUUID(), base64: bytes.toString("base64") };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(400, "This photo could not be read. Choose a valid JPEG, PNG or WebP under 20 megapixels.");
  }
}

export async function savePhoto(tx, itemId, fields, photo, previous = "") {
  fail(isStoredPhoto(fields.image_url) && fields.image_url !== previous, 400,
    "Choose your own photo or enter an HTTPS photo URL.");
  if (photo) {
    await tx.run("DELETE FROM item_photos WHERE item_id=?", [itemId]);
    await tx.run("INSERT INTO item_photos(id,item_id,content_base64) VALUES(?,?,?)", [photo.id, itemId, photo.base64]);
    fields.image_url = `/media/items/${photo.id}.jpg`;
  } else if (fields.image_url !== previous) {
    await tx.run("DELETE FROM item_photos WHERE item_id=?", [itemId]);
  }
}
