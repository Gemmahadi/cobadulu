// CobaDulu — AI Fitting Room server (Node 18+, zero dependencies).
// Serves the static frontend and proxies try-ons to the Clothsy AI API.
// The API key lives ONLY in the environment (CLOTHSY_API_KEY) — never in
// browser code, never in the repo. Without a key the server runs in honest
// DEMO mode: /api/tryon answers { mode: "demo" } and the frontend draws a
// clearly watermarked simulation instead of pretending it is an AI result.
//
// Run:  CLOTHSY_API_KEY=clothsy_live_... node server.js   (port 3000)
//       or put the key in a local .env file (gitignored, never commit it).
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { isLive, decodeDataUrl, runLiveTryOn, FRIENDLY, MAX_IMAGE_BYTES } = require("./lib/tryon");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const GARMENT_DIR = path.join(PUBLIC_DIR, "garments");

// Tiny .env loader for local dev (no dependency). Real deploys use env vars.
for (const envPath of [path.join(__dirname, ".env"), path.join(process.cwd(), ".env")]) {
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    break;
  }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { error: code, message: message || FRIENDLY[code] || code });
}

function readBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > limitBytes) { req.destroy(); reject(Object.assign(new Error("Body too large"), { code: "BODY_TOO_LARGE" })); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// Catalogue: id -> { file, title }. PNGs are rendered from the SVG art in
// public/garments (see scripts/render-garments.py). Keep in sync with
// public/catalogue.json, which the frontend reads.
const CATALOGUE = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, "catalogue.json"), "utf8"));

// Guard the paid API: at most 2 live try-ons at once (API allows 12 starts/min).
let liveInFlight = 0;

async function handleTryOn(req, res) {
  let payload;
  try {
    payload = JSON.parse(await readBody(req, 8 * 1024 * 1024));
  } catch (e) {
    return sendError(res, 400, "BAD_JSON", "Body harus JSON yang valid.");
  }

  if (payload.consent !== true) {
    return sendError(res, 403, "CONSENT_REQUIRED", "Centang persetujuan dulu: foto orang dewasa yang sudah setuju dipakai untuk try-on.");
  }
  const person = decodeDataUrl(payload.personDataUrl);
  if (!person) return sendError(res, 400, "UNSUPPORTED_IMAGE", "Foto orang harus JPEG/PNG (data URL base64).");
  if (person.buffer.length > MAX_IMAGE_BYTES) return sendError(res, 413, "IMAGE_TOO_LARGE");

  let garment;
  if (payload.garmentId) {
    const item = CATALOGUE.find((g) => g.id === payload.garmentId);
    if (!item) return sendError(res, 400, "BAD_GARMENT", "Pakaian katalog tidak ditemukan.");
    const file = path.join(GARMENT_DIR, item.image);
    if (!fs.existsSync(file)) return sendError(res, 500, "GARMENT_MISSING", "File gambar katalog hilang di server.");
    garment = { buffer: fs.readFileSync(file), contentType: "image/png" };
  } else {
    garment = decodeDataUrl(payload.garmentDataUrl);
    if (!garment) return sendError(res, 400, "UNSUPPORTED_IMAGE", "Foto pakaian harus JPEG/PNG (data URL base64).");
    if (garment.buffer.length > MAX_IMAGE_BYTES) return sendError(res, 413, "IMAGE_TOO_LARGE");
  }

  const title = typeof payload.title === "string" ? payload.title.slice(0, 120) : "Garment";

  // ---- DEMO mode: no key yet. Honest fallback, no fake "AI result". ----
  if (!isLive()) {
    return sendJson(res, 200, {
      mode: "demo",
      status: "success",
      demo: true,
      title,
      message: "Mode demo — API key Clothsy belum terpasang. Hasil di layar adalah simulasi ber-watermark, bukan try-on AI.",
    });
  }

  // ---- LIVE mode: real Clothsy API call, server-side only. ----
  if (liveInFlight >= 2) return sendError(res, 429, "RATE_LIMITED", "Server sedang memproses try-on lain. Coba lagi sebentar lagi.");
  liveInFlight += 1;
  try {
    const result = await runLiveTryOn({
      personBuffer: person.buffer,
      personContentType: person.contentType,
      garmentBuffer: garment.buffer,
      garmentContentType: garment.contentType,
      title,
    });
    if (result.status === "failed") {
      return sendJson(res, 200, { ...result, message: result.message || "Try-on gagal. Kredit sudah dikembalikan." });
    }
    return sendJson(res, 200, result);
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return sendError(res, status, err.code || "UPSTREAM_ERROR", FRIENDLY[err.code] || err.message);
  } finally {
    liveInFlight -= 1;
  }
}

async function handlePoll(req, res, url) {
  if (!isLive()) return sendError(res, 400, "NO_API_KEY", "Mode demo — tidak ada try-on live untuk di-poll.");
  const id = url.searchParams.get("id");
  if (!id) return sendError(res, 400, "BAD_REQUEST", "Parameter ?id= wajib.");
  try {
    const { getTryOn } = require("./lib/clothsy");
    const result = await getTryOn(id);
    return sendJson(res, 200, { mode: "live", id: result.id, status: result.status, resultUrl: result.resultUrl || null, message: result.message || null });
  } catch (err) {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 502;
    return sendError(res, status, err.code || "UPSTREAM_ERROR", FRIENDLY[err.code] || err.message);
  }
}

function serveStatic(req, res, url) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, pathname));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("404 — tidak ditemukan");
  }
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
    "Cache-Control": "public, max-age=3600",
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "GET" && url.pathname === "/api/status") {
    return sendJson(res, 200, { mode: isLive() ? "live" : "demo", hasKey: isLive() });
  }
  if (req.method === "POST" && url.pathname === "/api/tryon") return handleTryOn(req, res);
  if (req.method === "GET" && url.pathname === "/api/tryon") return handlePoll(req, res, url);
  if (req.method === "GET") return serveStatic(req, res, url);
  res.writeHead(405, { "Content-Type": "text/plain" });
  res.end("Method tidak diizinkan");
});

server.listen(PORT, () => {
  console.log(`CobaDulu jalan di http://localhost:${PORT} — mode: ${isLive() ? "LIVE (Clothsy API)" : "DEMO (tanpa API key)"}`);
});
