import { AppError } from "../utils/validation.js";
export function qrService({ fetcher = fetch, now = Date.now } = {}) {
  const cache = new Map(),
    pending = new Map();
  return async function getQr(target) {
    const stored = cache.get(target);
    if (stored && now() - stored.time < 86400000)
      return { ...stored, source: "cache" };
    if (pending.has(target)) return pending.get(target);
    const endpoint = new URL("https://api.qrserver.com/v1/create-qr-code/");
    endpoint.search = new URLSearchParams({
      data: target,
      size: "240x240",
      format: "png",
      qzone: "4",
    });
    const request = Promise.resolve()
      .then(() =>
        fetcher(endpoint, {
          signal: AbortSignal.timeout(5000),
          redirect: "error",
        }),
      )
      .then(async (response) => {
        if (!response.ok) throw new Error(`provider ${response.status}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (
          bytes.length > 200000 ||
          !bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        )
          throw new Error("invalid image");
        if (cache.size >= 100) cache.delete(cache.keys().next().value);
        const value = { bytes, time: now(), source: "live" };
        cache.set(target, value);
        return value;
      })
      .catch(() => {
        throw new AppError(
          503,
          "QR service is temporarily unavailable. Use the item link or try again shortly.",
        );
      })
      .finally(() => pending.delete(target));
    pending.set(target, request);
    return request;
  };
}
