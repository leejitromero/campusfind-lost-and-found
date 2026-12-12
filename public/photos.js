import { esc } from "./ui.js";
const MAX_FILE = 5 * 1024 * 1024;
let previewUrl;
export function clearPhotoPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
}
export function photoFields(url = "") {
  return `<fieldset class="photo-picker"><legend>Item photo <span>(optional)</span></legend>
    <label for="photo_file">Choose photo from your device</label>
    <input id="photo_file" name="photo_file" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help">
    <p id="photo-help" class="muted">JPEG, PNG or WebP, up to 5 MB and 20 megapixels. We resize photos for upload. Keep private ownership clues out of the photo.</p>
    <label for="image_url">Or use a photo URL</label><input id="image_url" name="image_url" type="text" inputmode="url" maxlength="500" placeholder="https://…" value="${esc(url)}">
    <div class="photo-preview" ${url ? "" : "hidden"}><img alt="Item photo preview" ${url ? `src="${esc(url)}"` : ""}><button type="button" class="button secondary" data-remove-photo>Remove photo</button></div>
    <p class="error" data-photo-error role="alert" hidden></p></fieldset>`;
}
function validFile(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP photo.");
  if (file.size > MAX_FILE) throw new Error("Photo must be 5 MB or smaller.");
  if (!file.size) throw new Error("Choose a photo that is not empty.");
}
function preview(form, url) {
  const box = form.querySelector(".photo-preview"), image = box.querySelector("img");
  box.hidden = !url;
  if (url) image.src = url; else image.removeAttribute("src");
}
document.addEventListener("change", (event) => {
  const form = event.target.closest('[data-form="item"]');
  if (!form || !["photo_file", "image_url"].includes(event.target.name)) return;
  const fileInput = form.elements.photo_file, urlInput = form.elements.image_url;
  const error = form.querySelector("[data-photo-error]");
  error.hidden = true;
  clearPhotoPreview();
  try {
    if (event.target === fileInput && fileInput.files[0]) {
      validFile(fileInput.files[0]);
      previewUrl = URL.createObjectURL(fileInput.files[0]);
      urlInput.disabled = true;
      preview(form, previewUrl);
    } else {
      urlInput.disabled = false;
      const url = urlInput.value.trim();
      preview(form, /^(https:\/\/|\/photos\/|\/media\/items\/)/.test(url) ? url : "");
    }
  } catch (e) {
    fileInput.value = "";
    urlInput.disabled = false;
    preview(form, "");
    error.textContent = e.message;
    error.hidden = false;
  }
});
document.addEventListener("click", (event) => {
  const remove = event.target.closest("[data-remove-photo]");
  if (!remove) return;
  const form = remove.closest("form");
  clearPhotoPreview();
  form.elements.photo_file.value = "";
  form.elements.image_url.value = "";
  form.elements.image_url.disabled = false;
  form.querySelector("[data-photo-error]").hidden = true;
  preview(form, "");
});
export async function preparePhotoUpload(form, data) {
  delete data.photo_file;
  const file = form.elements.photo_file.files[0];
  if (!file) return;
  validFile(file);
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error("This photo could not be read. Choose another image."); });
  try {
    if (bitmap.width * bitmap.height > 20000000) throw new Error("Choose a photo under 20 megapixels.");
    const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "white"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size > 2 * 1024 * 1024) throw new Error("Photo is too large. Choose a smaller image.");
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(new Error("Photo could not be read. Try again."));
      reader.readAsDataURL(blob);
    });
    data.image_upload = { base64 };
    data.image_url = "";
  } finally { bitmap.close(); }
}
