// CobaDulu frontend — no framework, no build step.
// The API key never reaches this file: try-ons go through /api/tryon on
// our own server, which holds the key. In demo mode the server answers
// { mode: "demo" } and we draw a clearly watermarked simulation locally.
"use strict";

const $ = (s) => document.querySelector(s);
const state = {
  mode: "demo",
  catalogue: [],
  personFile: null,      // File (downscaled dataURL kept separately)
  personDataUrl: null,   // downscaled JPEG data URL
  personIsSample: false,
  garmentId: null,       // catalogue selection
  garmentFile: null,     // own upload (File)
  garmentDataUrl: null,  // downscaled data URL
  size: "M",
  result: null,          // { title, resultUrl?, mode }
  cart: JSON.parse(localStorage.getItem("cobadulu-cart") || "[]"),
};

const idr = (n) => "Rp " + n.toLocaleString("id-ID");

// ---------- helpers ----------
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => { t.hidden = true; }, 4500);
}

/** Downscale an image File to max 1600px JPEG (keeps uploads small + under the 4 MB API limit). */
function fileToDataUrl(file, maxDim = 1600) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Gambar tidak bisa dibaca.")); };
    img.src = url;
  });
}

function dataUrlToImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gambar tidak bisa dibaca."));
    img.src = dataUrl;
  });
}

// ---------- status ----------
async function loadStatus() {
  try {
    const r = await fetch("/api/status");
    const j = await r.json();
    state.mode = j.mode;
    const badge = $("#modeBadge");
    if (j.mode === "live") {
      badge.textContent = "● LIVE · Clothsy AI";
      badge.className = "badge badge-live";
      $("#liveBanner").hidden = false;
    } else {
      badge.textContent = "● MODE DEMO · tanpa API key";
      badge.className = "badge badge-demo";
      $("#demoBanner").hidden = false;
    }
  } catch {
    $("#modeBadge").textContent = "● MODE DEMO · server tidak terjangkau";
    $("#modeBadge").className = "badge badge-demo";
    $("#demoBanner").hidden = false;
  }
}

// ---------- catalogue ----------
async function loadCatalogue() {
  const r = await fetch("/catalogue.json");
  state.catalogue = await r.json();
  const grid = $("#catalogueGrid");
  grid.innerHTML = "";
  for (const g of state.catalogue) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    card.dataset.id = g.id;
    card.innerHTML = `<img src="/garments/${g.image}" alt="${g.name}" loading="lazy">
      <span class="card-body"><span class="card-name">${g.name}</span><br>
      <span class="card-price">${g.priceLabel}</span><br>
      <span class="card-cat">${g.category} · ${g.occasion.join(", ")}</span></span>`;
    card.addEventListener("click", () => selectGarment(g.id));
    grid.appendChild(card);
  }
}

function selectGarment(id) {
  state.garmentId = id;
  state.garmentFile = null;
  state.garmentDataUrl = null;
  $("#garmentPreview").hidden = true;
  document.querySelectorAll(".card").forEach((c) => c.classList.toggle("selected", c.dataset.id === id));
  const g = state.catalogue.find((x) => x.id === id);
  $("#fitNote").textContent = g ? `Ukuran ${state.size} — ${g.fitNote}` : "";
  refreshTryButton();
}

// ---------- person photo ----------
async function setPerson(file, isSample = false) {
  if (file.size > 4 * 1024 * 1024) { toast("Foto lebih dari 4 MB — pakai foto yang lebih kecil."); return; }
  try {
    state.personDataUrl = await fileToDataUrl(file);
  } catch (e) { toast(e.message); return; }
  state.personFile = file;
  state.personIsSample = isSample;
  $("#personImg").src = state.personDataUrl;
  $("#personPreview").hidden = false;
  $("#personDrop").style.display = "none";
  refreshTryButton();
}

function wireDropzone(dropEl, inputEl, onFile) {
  dropEl.addEventListener("click", () => inputEl.click());
  inputEl.addEventListener("change", () => { if (inputEl.files[0]) onFile(inputEl.files[0]); });
  ["dragover", "dragenter"].forEach((ev) => dropEl.addEventListener(ev, (e) => { e.preventDefault(); dropEl.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => dropEl.addEventListener(ev, (e) => { e.preventDefault(); dropEl.classList.remove("over"); }));
  dropEl.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) onFile(f); });
}

// ---------- try-on ----------
function refreshTryButton() {
  const ready = state.personDataUrl && (state.garmentId || state.garmentDataUrl) && $("#consentBox").checked;
  $("#tryBtn").disabled = !ready;
  $("#tryHint").textContent = ready
    ? "Siap. Hasil biasanya muncul di bawah 30 detik."
    : "Lengkapi langkah 1–2 dan centang persetujuan untuk mencoba.";
}

function setProgress(stage) {
  document.querySelectorAll("#progressSteps li").forEach((li) => {
    const order = ["upload-person", "upload-garment", "tryon", "polling"];
    const liIdx = order.indexOf(li.dataset.stage);
    const curIdx = order.indexOf(stage);
    li.classList.toggle("done", liIdx < curIdx);
    li.classList.toggle("active", li.dataset.stage === stage);
  });
}

/** Demo-mode composite: garment drawn over the person photo + big watermark.
 *  This is deliberately, visibly a simulation — never presented as an AI result. */
async function makeDemoComposite() {
  const person = await dataUrlToImage(state.personDataUrl);
  const garmentSrc = state.garmentDataUrl || `/garments/${state.catalogue.find((g) => g.id === state.garmentId).image}`;
  const garment = await dataUrlToImage(garmentSrc);
  const c = document.createElement("canvas");
  const W = person.width, H = person.height;
  c.width = W; c.height = H;
  const x = c.getContext("2d");
  x.drawImage(person, 0, 0);
  // Garment over the torso area (rough framing for a full-body photo).
  const gw = W * 0.46, gh = gw * (garment.height / garment.width);
  x.globalAlpha = 0.92;
  x.drawImage(garment, (W - gw) / 2, H * 0.24, gw, gh);
  x.globalAlpha = 1;
  // Watermark: repeated diagonal "SIMULASI DEMO" so nobody mistakes it for AI output.
  // Text is fitted to the canvas width so nothing gets clipped.
  const fitText = (text, maxW, startPx, weight = "bold") => {
    let px = startPx;
    x.font = `${weight} ${px}px sans-serif`;
    while (px > 10 && x.measureText(text).width > maxW) { px -= 2; x.font = `${weight} ${px}px sans-serif`; }
    return px;
  };
  x.save();
  x.translate(W / 2, H / 2);
  x.rotate(-0.5);
  x.textAlign = "center";
  x.fillStyle = "rgba(138,74,46,0.85)";
  fitText("SIMULASI DEMO", W * 0.92, Math.round(W / 14));
  x.fillText("SIMULASI DEMO", 0, -H * 0.08);
  x.fillText("SIMULASI DEMO", 0, H * 0.08);
  x.fillStyle = "rgba(60,50,40,0.8)";
  fitText("BUKAN HASIL AI", W * 0.92, Math.round(W / 26));
  x.fillText("BUKAN HASIL AI", 0, H * 0.16);
  x.restore();
  return c.toDataURL("image/jpeg", 0.88);
}

async function runTryOn() {
  const g = state.garmentId ? state.catalogue.find((x) => x.id === state.garmentId) : null;
  $("#progressOverlay").hidden = false;
  setProgress("upload-person");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    const body = {
      personDataUrl: state.personDataUrl,
      title: g ? g.name : "Pakaian sendiri",
      consent: true,
      size: state.size,
    };
    if (state.garmentId) body.garmentId = state.garmentId;
    else body.garmentDataUrl = state.garmentDataUrl;

    const res = await fetch("/api/tryon", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.message || `Server error ${res.status}`);
    setProgress("polling");

    if (j.mode === "demo") {
      const composite = await makeDemoComposite();
      showResult({ mode: "demo", title: body.title, resultUrl: composite, isDemoComposite: true });
      toast("Mode demo: ini simulasi ber-watermark, bukan hasil AI.");
    } else if (j.status === "success" && j.resultUrl) {
      showResult({ mode: "live", title: body.title, resultUrl: j.resultUrl });
    } else if (j.status === "pending" && j.id) {
      // Server usually polls internally; fall back to client polling here.
      const done = await pollTryOn(j.id);
      if (done.status === "success" && done.resultUrl) showResult({ mode: "live", title: body.title, resultUrl: done.resultUrl });
      else throw new Error(done.message || "Try-on tidak selesai.");
    } else {
      throw new Error(j.message || "Try-on gagal.");
    }
  } catch (e) {
    toast(e.name === "AbortError" ? "Try-on kehabisan waktu (120 dtk). Coba lagi." : (e.message || "Try-on gagal."));
  } finally {
    clearTimeout(timeout);
    $("#progressOverlay").hidden = true;
  }
}

async function pollTryOn(id) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    const r = await fetch(`/api/tryon?id=${encodeURIComponent(id)}`);
    const j = await r.json();
    if (j.status !== "pending") return j;
  }
  return { status: "failed", message: "Try-on tidak selesai dalam 90 detik." };
}

function showResult({ mode, title, resultUrl, isDemoComposite }) {
  state.result = { mode, title, resultUrl, isDemoComposite: !!isDemoComposite };
  $("#afterImg").src = resultUrl;
  $("#beforeImg").src = state.personDataUrl;
  $("#downloadBtn").href = resultUrl;
  $("#resultCaption").textContent = mode === "demo"
    ? `${title} — SIMULASI DEMO (bukan hasil AI). Pasang API key Clothsy untuk try-on sungguhan.`
    : `${title} — hasil try-on AI (Clothsy). Geser pembatas untuk membandingkan sebelum / sesudah.`;
  document.querySelector(".tag-after").textContent = mode === "demo" ? "SIMULASI" : "SESUDAH · AI";
  $("#resultPanel").hidden = false;
  $("#resultPanel").scrollIntoView({ behavior: "smooth" });
}

// ---------- before/after slider ----------
function initSlider() {
  const box = $("#compareBox");
  const setPos = (clientX) => {
    const r = box.getBoundingClientRect();
    const pct = Math.max(2, Math.min(98, ((clientX - r.left) / r.width) * 100));
    $("#beforeImg").style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    $("#compareHandle").style.left = pct + "%";
  };
  let dragging = false;
  box.addEventListener("pointerdown", (e) => { dragging = true; setPos(e.clientX); box.setPointerCapture(e.pointerId); });
  box.addEventListener("pointermove", (e) => { if (dragging) setPos(e.clientX); });
  box.addEventListener("pointerup", () => { dragging = false; });
}

// ---------- lookbook ----------
function loadLookbook() {
  const items = JSON.parse(localStorage.getItem("cobadulu-lookbook") || "[]");
  const grid = $("#lookbookGrid");
  grid.innerHTML = "";
  if (!items.length) { grid.innerHTML = '<p class="empty">Belum ada look tersimpan.</p>'; return; }
  for (const it of items) {
    const f = document.createElement("figure");
    f.innerHTML = `<img src="${it.thumb}" alt="${it.title}"><figcaption>${it.title}<br><small>${it.date}</small></figcaption>`;
    grid.appendChild(f);
  }
}

async function saveLook() {
  if (!state.result) return;
  const img = await dataUrlToImage(state.result.resultUrl).catch(() => null);
  let thumb = state.result.resultUrl;
  if (img) {
    const c = document.createElement("canvas");
    const s = Math.min(1, 360 / Math.max(img.width, img.height));
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    thumb = c.toDataURL("image/jpeg", 0.8);
  }
  const items = JSON.parse(localStorage.getItem("cobadulu-lookbook") || "[]");
  items.unshift({ title: state.result.title, thumb, date: new Date().toLocaleDateString("id-ID") });
  localStorage.setItem("cobadulu-lookbook", JSON.stringify(items.slice(0, 8)));
  loadLookbook();
  toast("Look disimpan ke Lookbook.");
}

// ---------- cart ----------
function renderCart() {
  $("#cartCount").textContent = state.cart.length;
  const ul = $("#cartItems");
  ul.innerHTML = "";
  let total = 0;
  state.cart.forEach((it, i) => {
    total += it.price;
    const li = document.createElement("li");
    li.innerHTML = `<span>${it.name} · ${it.size}</span><span>${idr(it.price)} <button data-i="${i}" class="btn btn-ghost btn-small" type="button">✕</button></span>`;
    li.querySelector("button").addEventListener("click", () => { state.cart.splice(i, 1); saveCart(); renderCart(); });
    ul.appendChild(li);
  });
  if (!state.cart.length) ul.innerHTML = "<li>Keranjang masih kosong.</li>";
  $("#cartTotal").textContent = idr(total);
  localStorage.setItem("cobadulu-cart", JSON.stringify(state.cart));
}
function saveCart() { localStorage.setItem("cobadulu-cart", JSON.stringify(state.cart)); }

// ---------- wire up ----------
document.addEventListener("DOMContentLoaded", () => {
  loadStatus();
  loadCatalogue();
  loadLookbook();
  renderCart();
  initSlider();

  wireDropzone($("#personDrop"), $("#personInput"), (f) => setPerson(f));
  wireDropzone($("#garmentDrop"), $("#garmentInput"), async (f) => {
    if (f.size > 4 * 1024 * 1024) { toast("Foto pakaian lebih dari 4 MB."); return; }
    try { state.garmentDataUrl = await fileToDataUrl(f); } catch (e) { toast(e.message); return; }
    state.garmentFile = f;
    state.garmentId = null;
    document.querySelectorAll(".card").forEach((c) => c.classList.remove("selected"));
    $("#garmentImg").src = state.garmentDataUrl;
    $("#garmentPreview").hidden = false;
    $("#fitNote").textContent = "Pakaian sendiri — catatan fit tidak tersedia.";
    refreshTryButton();
  });

  $("#personRemove").addEventListener("click", () => {
    state.personFile = null; state.personDataUrl = null; state.personIsSample = false;
    $("#personPreview").hidden = true;
    $("#personDrop").style.display = "";
    $("#personInput").value = "";
    refreshTryButton();
  });
  $("#garmentRemove").addEventListener("click", () => {
    state.garmentFile = null; state.garmentDataUrl = null;
    $("#garmentPreview").hidden = true;
    $("#garmentInput").value = "";
    refreshTryButton();
  });

  $("#sampleBtn").addEventListener("click", async () => {
    toast("Memuat ilustrasi contoh…");
    const r = await fetch("/samples/person-illustration.png");
    const blob = await r.blob();
    await setPerson(new File([blob], "contoh.png", { type: "image/png" }), true);
    toast("Ilustrasi contoh dipakai — untuk try-on AI sungguhan, upload fotomu sendiri.");
  });

  $("#consentBox").addEventListener("change", refreshTryButton);

  $("#sizeRow").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-size]");
    if (!b) return;
    state.size = b.dataset.size;
    document.querySelectorAll("#sizeRow button").forEach((x) => x.classList.toggle("active", x === b));
    const g = state.garmentId ? state.catalogue.find((x) => x.id === state.garmentId) : null;
    if (g) $("#fitNote").textContent = `Ukuran ${state.size} — ${g.fitNote}`;
  });

  $("#tryBtn").addEventListener("click", runTryOn);
  $("#saveLookBtn").addEventListener("click", saveLook);
  $("#addCartBtn").addEventListener("click", () => {
    const g = state.garmentId ? state.catalogue.find((x) => x.id === state.garmentId) : null;
    if (!g) { toast("Keranjang hanya untuk pakaian katalog."); return; }
    state.cart.push({ id: g.id, name: g.name, price: g.price, size: state.size });
    saveCart(); renderCart();
    toast(`${g.name} (${state.size}) masuk keranjang.`);
  });
  $("#againBtn").addEventListener("click", () => {
    $("#resultPanel").hidden = true;
    document.querySelector("#step2").scrollIntoView({ behavior: "smooth" });
  });

  $("#cartBtn").addEventListener("click", () => { $("#cartDrawer").hidden = false; });
  $("#cartClose").addEventListener("click", () => { $("#cartDrawer").hidden = true; });
  $("#cartDrawer").addEventListener("click", (e) => { if (e.target === $("#cartDrawer")) $("#cartDrawer").hidden = true; });
  $("#checkoutBtn").addEventListener("click", () => { $("#checkoutMsg").hidden = false; });
});
