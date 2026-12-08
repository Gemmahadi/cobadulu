// Shared try-on request logic (used by server.js and api/tryon.js).
// Pure logic: no HTTP plumbing here. The API key never leaves the server.
const clothsy = require("./clothsy");

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function isLive() {
  return Boolean(process.env.CLOTHSY_API_KEY);
}

/** Detect JPEG/PNG from magic bytes; returns "image/jpeg" | "image/png" | null. */
function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  return null;
}

/** Decode a data: URL (data:image/jpeg;base64,...) into { buffer, contentType }. */
function decodeDataUrl(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buffer = Buffer.from(m[2], "base64");
  const contentType = detectImageType(buffer);
  if (!contentType) return null;
  return { buffer, contentType };
}

const FRIENDLY = {
  INVALID_API_KEY: "API key Clothsy tidak valid atau sudah dicabut.",
  INSUFFICIENT_CREDITS: "Kredit try-on habis. Minta kredit tambahan ke tim Clothsy.",
  CONSENT_REQUIRED: "Persetujuan (consent) wajib dicentang.",
  PERSON_PHOTO_REJECTED: "Foto orang tidak bisa dipakai: pastikan satu orang dewasa, seluruh badan terlihat, menghadap kamera.",
  GARMENT_REJECTED: "Foto pakaian ini tidak bisa dipakai untuk try-on. Coba foto produk lain dengan latar polos.",
  IMAGE_REJECTED: "Salah satu gambar tidak bisa dipakai untuk try-on.",
  IMAGE_TOO_LARGE: "Gambar lebih dari 4 MB. Pakai foto yang lebih kecil.",
  UNSUPPORTED_IMAGE: "Format gambar harus JPEG atau PNG.",
  RATE_LIMITED: "Terlalu banyak try-on sekaligus. Tunggu sebentar lalu coba lagi.",
  NO_API_KEY: "API key belum terpasang di server.",
};

/**
 * Run one try-on.
 * @param {object} args
 * @param {Buffer} args.personBuffer
 * @param {string} args.personContentType
 * @param {Buffer} args.garmentBuffer
 * @param {string} args.garmentContentType
 * @param {string} [args.title]
 * @param {(stage: string) => void} [args.onStage]
 * @returns {Promise<{mode:"live", id, status, resultUrl, message?}>}
 */
async function runLiveTryOn(args) {
  const result = await clothsy.runTryOn({
    personBuffer: args.personBuffer,
    personFilename: "shopper.jpg",
    personContentType: args.personContentType,
    garmentBuffer: args.garmentBuffer,
    garmentFilename: "garment.jpg",
    garmentContentType: args.garmentContentType,
    title: args.title,
    onStage: args.onStage,
  });
  return { mode: "live", id: result.id, status: result.status, resultUrl: result.resultUrl || null, message: result.message || null };
}

module.exports = { isLive, detectImageType, decodeDataUrl, runLiveTryOn, FRIENDLY, MAX_IMAGE_BYTES };
