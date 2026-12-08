// Vercel serverless entry for POST /api/tryon (same logic as server.js).
// Catalogue garment images are fetched from this deployment's own public URL.
const { isLive, decodeDataUrl, runLiveTryOn, FRIENDLY, MAX_IMAGE_BYTES } = require("../lib/tryon");

const CATALOGUE = require("../public/catalogue.json");

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "METHOD_NOT_ALLOWED" });
  let payload;
  try { payload = await readJson(req); } catch { return res.status(400).json({ error: "BAD_JSON" }); }

  if (payload.consent !== true) {
    return res.status(403).json({ error: "CONSENT_REQUIRED", message: "Centang persetujuan dulu." });
  }
  const person = decodeDataUrl(payload.personDataUrl);
  if (!person) return res.status(400).json({ error: "UNSUPPORTED_IMAGE", message: "Foto orang harus JPEG/PNG." });
  if (person.buffer.length > MAX_IMAGE_BYTES) return res.status(413).json({ error: "IMAGE_TOO_LARGE" });

  let garment;
  if (payload.garmentId) {
    const item = CATALOGUE.find((g) => g.id === payload.garmentId);
    if (!item) return res.status(400).json({ error: "BAD_GARMENT" });
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const proto = req.headers["x-forwarded-proto"] || "https";
    const url = `${proto}://${host}/garments/${item.image}`;
    const r = await fetch(url);
    if (!r.ok) return res.status(500).json({ error: "GARMENT_MISSING" });
    garment = { buffer: Buffer.from(await r.arrayBuffer()), contentType: "image/png" };
  } else {
    garment = decodeDataUrl(payload.garmentDataUrl);
    if (!garment) return res.status(400).json({ error: "UNSUPPORTED_IMAGE", message: "Foto pakaian harus JPEG/PNG." });
    if (garment.buffer.length > MAX_IMAGE_BYTES) return res.status(413).json({ error: "IMAGE_TOO_LARGE" });
  }

  const title = typeof payload.title === "string" ? payload.title.slice(0, 120) : "Garment";

  if (!isLive()) {
    return res.status(200).json({
      mode: "demo", status: "success", demo: true, title,
      message: "Mode demo — API key Clothsy belum terpasang. Hasil di layar adalah simulasi ber-watermark, bukan try-on AI.",
    });
  }
  try {
    const result = await runLiveTryOn({
      personBuffer: person.buffer, personContentType: person.contentType,
      garmentBuffer: garment.buffer, garmentContentType: garment.contentType, title,
    });
    return res.status(200).json(result);
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return res.status(status).json({ error: err.code || "UPSTREAM_ERROR", message: FRIENDLY[err.code] || err.message });
  }
};
