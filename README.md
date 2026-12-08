# CobaDulu — Coba dulu, baru beli

AI fitting room untuk fashion Indonesia. Upload fotomu, pilih pakaian, lihat
pakaian itu **di badanmu sendiri** sebelum checkout — supaya tidak salah ukuran
dan tidak retur.

Dibangun untuk **HackTheFashion Global'26** (Devpost, FabricVTON/Clothsy),
track **Try-On Commerce**. Ditenagai **Clothsy AI try-on API**.

## Cara jalan

```bash
# Tanpa API key: mode demo (alur lengkap, hasil simulasi ber-watermark)
node server.js
# -> http://localhost:3000

# Dengan API key (try-on AI sungguhan):
CLOTHSY_API_KEY=clothsy_live_... node server.js
# atau tulis di .env (disalin dari .env.example — JANGAN commit .env)
```

Butuh Node.js 18+. **Tanpa dependency** — server memakai `http` + `fetch`
bawaan Node, frontend tanpa framework dan tanpa build step.

## Cara dapat API key

1. Daftar hackathon di https://hackthefashion-global-26.devpost.com/
2. Isi form: **https://forms.gle/2vWGy3oZnfDJRQwv8**
   (key + 100 try-on gratis dikirim via email dalam ±24 jam)
3. Nilai yang sudah disiapkan untuk form itu ada di `../FORM-API-KEY.md`.
4. Pasang key sebagai `CLOTHSY_API_KEY` (env server / Vercel / Render).
   **Jangan pernah** taruh key di kode browser atau repo publik.

## Arsitektur

```
public/                 Frontend statis (HTML/CSS/JS, tanpa build)
  index.html            Alur 3 langkah + hasil before/after + lookbook + keranjang
  app.js                Upload + downscale (max 1600px) + slider + lookbook + cart
  catalogue.json        6 pakaian katalog (harga IDR, catatan fit, occasion)
  garments/*.png        Gambar katalog (dirender dari SVG di garments/*.svg)
  samples/              Ilustrasi orang contoh (BUKAN foto asli — untuk uji alur)
server.js               Server Node zero-dep: file statis + /api/status + /api/tryon
api/tryon.js            Entri serverless yang sama untuk Vercel
api/status.js           Entri serverless GET /api/status untuk Vercel
lib/clothsy.js          Client API Clothsy (upload /images, POST /tryons/sync, polling)
lib/tryon.js            Logika try-on bersama (validasi, decode data URL, mode demo/live)
scripts/render-garments.py  SVG katalog -> PNG (butuh Playwright + Chromium)
scripts/shots.py        Screenshot desktop/mobile + video draf alur demo
```

### Alur try-on (live)

1. Browser kirim `POST /api/tryon` (JSON: foto orang + `garmentId` katalog
   atau foto pakaian sendiri, `title`, `consent: true`).
2. Server upload kedua gambar ke `POST /images` (field multipart `file`,
   gratis, id berlaku 24 jam).
3. Server panggil `POST /tryons/sync` dengan `personImageId`,
   `garmentImageId`, `title`, `consent: true`, header `Idempotency-Key`
   (UUID baru per try-on; retry memakai key yang sama supaya tidak
   kena charge dua kali).
4. Jawaban 200 = selesai (`resultUrl`, berlaku 24 jam); 202 = masih
   `pending` → server polling `GET /tryons/{id}` tiap 2,5 detik (maks 90 dtk).
5. Key tidak pernah keluar dari server. Server membatasi 2 try-on live
   bersamaan (API mengizinkan 12 start/menit).

### Mode demo (tanpa key)

Server menjawab `{ mode: "demo" }` dan frontend menggambar komposit
**ber-watermark "SIMULASI DEMO — BUKAN HASIL AI"** dari foto + gambar
pakaian. Sengaja dibuat jelas-jelas simulasi — tidak ada hasil palsu yang
disajikan sebagai hasil AI.

## Fitur (lebih dari sekadar wrapper API)

- Katalog 6 pakaian Indonesia (batik, denim, hoodie, dress linen…) dengan
  harga IDR, catatan fit per ukuran, dan tag occasion.
- Upload pakaian sendiri + pilih ukuran (S/M/L/XL).
- Slider before/after (geser pembatas).
- Lookbook: simpan hasil try-on (di browser saja, maks 8).
- Keranjang belanja (demo) dengan total IDR — cerita commerce-nya: coba
  dulu → yakin → beli → retur berkurang.
- Consent + catatan privasi di UI (dewasa saja, foto tidak disimpan server,
  Clothsy menghapus foto maks 35 hari).

## Deploy

- **Render / Railway / VPS apa pun:** `node server.js`, set env
  `CLOTHSY_API_KEY` (lihat `render.yaml`).
- **Vercel:** import repo ini, set env `CLOTHSY_API_KEY`, deploy.
  `api/tryon.js` + `api/status.js` adalah serverless function; `public/`
  disajikan sebagai file statis. Gambar katalog diambil function dari URL
  publik deployment yang sama.

## Tes lokal

```bash
node server.js &            # :3000, mode demo
# smoke test API demo:
curl -s http://localhost:3000/api/status
python3 scripts/shots.py   # screenshot + video draf (butuh Playwright)
```

## Privasi & aturan pakai

- Hanya foto orang dewasa yang sudah setuju. Jangan unggah foto anak di
  bawah umur, jangan unggah foto orang lain tanpa izin.
- Foto diteruskan ke Clothsy hanya untuk try-on yang diminta; server kami
  tidak menyimpan foto. Clothsy menyimpan foto yang diunggah maksimal
  35 hari lalu menghapusnya (lihat docs Clothsy).
- Gambar katalog adalah ilustrasi produk yang digambar sendiri; untuk hasil
  try-on terbaik, upload foto produk asli berlatar polos.

## Lisensi

MIT — lihat `LICENSE`.
