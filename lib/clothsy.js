// Clothsy AI try-on API client (raw HTTP, no dependencies).
// Docs: https://clothsyai.fabricvton.com/docs/api
//   Base URL: https://api.clothsyai.fabricvton.com/api/v1
//   Auth: Authorization: Bearer <CLOTHSY_API_KEY> on every request.
//   Flow: POST /images (multipart, field "file") -> img_... id (24h, free)
//         POST /tryons/sync {personImageId|personImageUrl,
//                            garmentImageId|garmentImageUrl, title?, consent:true}
//           -> 200 {id, status:"success"|"failed", resultUrl, message?}
//           -> 202 {id, status:"pending", pollUrl} -> poll GET /tryons/{id}
//   Limits: images <= 4 MB JPEG/PNG; 12 try-on starts/min; 30 uploads/min.
//   resultUrl is public and works for 24 hours.

const BASE_URL = process.env.CLOTHSY_BASE_URL || "https://api.clothsyai.fabricvton.com/api/v1";

function apiKey() {
  const key = process.env.CLOTHSY_API_KEY;
  if (!key) throw Object.assign(new Error("CLOTHSY_API_KEY is not set"), { code: "NO_API_KEY" });
  return key;
}

function newIdempotencyKey() {
  // crypto.randomUUID is available in Node 18+.
  const { randomUUID } = require("node:crypto");
  return randomUUID();
}

async function readError(res) {
  let body = "";
  try { body = await res.text(); } catch { /* ignore */ }
  let code = `HTTP_${res.status}`;
  let message = body.slice(0, 300);
  try {
    const j = JSON.parse(body);
    if (j.code) code = j.code;
    if (j.message) message = j.message;
    if (j.error) message = String(j.error);
  } catch { /* keep raw body */ }
  const err = new Error(message || `Clothsy API error ${res.status}`);
  err.code = code;
  err.status = res.status;
  return err;
}

/**
 * Upload one image (Buffer) to Clothsy. Returns { id, expiresAt }.
 * @param {Buffer} buffer - JPEG or PNG bytes, <= 4 MB.
 * @param {string} filename - e.g. "shopper.jpg"
 * @param {string} contentType - "image/jpeg" | "image/png"
 */
async function uploadImage(buffer, filename, contentType) {
  if (!Buffer.isBuffer(buffer)) throw new Error("uploadImage expects a Buffer");
  if (buffer.length > 4 * 1024 * 1024) {
    throw Object.assign(new Error("Image is larger than 4 MB"), { code: "IMAGE_TOO_LARGE" });
  }
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: contentType }), filename);
  const res = await fetch(`${BASE_URL}/images`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}` },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status !== 201) throw await readError(res);
  return res.json(); // { id, expiresAt }
}

/**
 * Create a try-on (sync endpoint: waits up to ~45s for the result).
 * @param {object} params
 * @param {string} [params.personImageId]
 * @param {string} [params.personImageUrl]
 * @param {string} [params.garmentImageId]
 * @param {string} [params.garmentImageUrl]
 * @param {string} [params.title] - product name, <= 120 chars (improves fit/placement)
 * @param {string} [params.idempotencyKey] - reuse the same key when retrying
 * @returns {Promise<{id,status,resultUrl?,message?,pollUrl?}>}
 */
async function createTryOnSync(params) {
  const body = { consent: true };
  if (params.personImageId) body.personImageId = params.personImageId;
  if (params.personImageUrl) body.personImageUrl = params.personImageUrl;
  if (params.garmentImageId) body.garmentImageId = params.garmentImageId;
  if (params.garmentImageUrl) body.garmentImageUrl = params.garmentImageUrl;
  if (params.title) body.title = String(params.title).slice(0, 120);

  const res = await fetch(`${BASE_URL}/tryons/sync`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Idempotency-Key": params.idempotencyKey || newIdempotencyKey(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    // Docs: give the client a timeout of at least 70 seconds.
    signal: AbortSignal.timeout(75_000),
  });
  if (res.status !== 200 && res.status !== 202) throw await readError(res);
  return res.json();
}

/** GET /tryons/{id} -> { id, status: "pending"|"success"|"failed", resultUrl, message? } */
async function getTryOn(id) {
  const res = await fetch(`${BASE_URL}/tryons/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${apiKey()}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw await readError(res);
  return res.json();
}

/**
 * Full flow: upload person + garment buffers, run sync try-on, poll if 202.
 * @param {object} args
 * @param {Buffer} args.personBuffer
 * @param {string} args.personFilename
 * @param {string} args.personContentType
 * @param {Buffer} args.garmentBuffer
 * @param {string} args.garmentFilename
 * @param {string} args.garmentContentType
 * @param {string} [args.title]
 * @param {(stage: string) => void} [args.onStage] - progress callback
 * @returns {Promise<{id,status,resultUrl,message?}>}
 */
async function runTryOn(args) {
  const onStage = args.onStage || (() => {});
  onStage("upload-person");
  const person = await uploadImage(args.personBuffer, args.personFilename, args.personContentType);
  onStage("upload-garment");
  const garment = await uploadImage(args.garmentBuffer, args.garmentFilename, args.garmentContentType);
  onStage("tryon");
  const idem = newIdempotencyKey();
  let result;
  try {
    result = await createTryOnSync({
      personImageId: person.id,
      garmentImageId: garment.id,
      title: args.title,
      idempotencyKey: idem,
    });
  } catch (err) {
    // If our connection dropped mid-request, the try-on carries on server-side.
    // Repeating with the SAME idempotency key picks it back up without a
    // second charge (per Clothsy docs).
    if (err && err.name === "TimeoutError") {
      onStage("polling");
      result = await createTryOnSync({
        personImageId: person.id,
        garmentImageId: garment.id,
        title: args.title,
        idempotencyKey: idem,
      });
    } else {
      throw err;
    }
  }
  // Sync endpoint may answer 202: keep polling every 2-3s until done.
  const deadline = Date.now() + 90_000;
  while (result.status === "pending") {
    if (Date.now() > deadline) break;
    onStage("polling");
    await new Promise((r) => setTimeout(r, 2500));
    result = await getTryOn(result.id);
  }
  return result;
}

module.exports = { BASE_URL, uploadImage, createTryOnSync, getTryOn, runTryOn };
