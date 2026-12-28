# Domino Team — 2 vs 2

Game kartu **Domino Team 2 vs 2** interaktif bergaya meja felt emerald & emas — mendukung **Mode Solo (vs Bot AI)** dan **Mabar Online (2–4 Pemain + Auto Bot AI)** lewat server WebSocket.

## Cara Menjalankan

### 1. Mode Solo (Offline / GitHub Pages / PWA)
Buka [index.html](index.html) langsung di browser (atau akses lewat GitHub Pages / server lokal). Game juga menyertakan **Service Worker** ([sw.js](sw.js)) dan ikon PWA sehingga mode Solo dapat dimainkan offline setelah dibuka sekali di HTTPS/`localhost`.

### 2. Mode Mabar Online (Server VPS)
Server backend berada di [server/](server/) (1 port untuk static web allowlist + WebSocket `/ws`):

```bash
cd server
npm ci
PORT=3001 npm start
```

Lalu buka `http://localhost:3001` (atau domain VPS setelah dipasang reverse proxy HTTPS seperti di [server/DEPLOY.md](server/DEPLOY.md)).
- Masuk tab **Mabar Online**, isi nama pemain, lalu klik **Buat Room Mabar**.
- Bagikan **Kode Room** (6 karakter) atau klik **Salin Link Invite** agar teman langsung gabung.
- Parameter `?server=` pada link invite hanya berlaku untuk sesi tersebut dan tidak menimpa server default yang disimpan pemain.
- Pilih kursi **Tim A** atau **Tim B** di lobby. Kursi kosong otomatis dijalankan **Bot AI**.

### 3. Deploy Gratis di Cloudflare Workers + Durable Objects (Tanpa VPS & Tanpa Kartu Kredit)
Repo ini sudah siap 1-klik di **Cloudflare Workers Free Plan** (`wrangler.toml` + `cloudflare/worker.js` memakai Durable Object SQLite `DominoHub` + Static Assets Edge):
1. Login ke [dash.cloudflare.com](https://dash.cloudflare.com) (gratis, tanpa kartu kredit).
2. Buka **Compute (Workers & Pages) → Create → Workers → Connect to Git**.
3. Pilih repo `SyafrieArrahman/Domino-Team` → biarkan **Build command** default/kosong (otomatis dijalankan dari `wrangler.toml`: `node scripts/prepare-cf.mjs`) dan **Deploy command** `npx wrangler deploy` → klik **Deploy**.
4. Setelah aktif, langsung main di URL `https://domino-team.<subdomain>.workers.dev` (web + WebSocket `/ws` menyatu di 1 domain tanpa cold start!).

### 4. Alternatif: Deploy Server Mabar di Render.com
Repo ini juga menyertakan Blueprint [render.yaml](render.yaml) (region **Singapore**, plan **Free**).

## Fitur Utama

- **Engine Bersama (Solo & Online):** Logika permainan diekstrak ke [js/engine.js](js/engine.js) sehingga aturan Solo dan Server selalu sinkron.
- **Level Bot AI:** Pilih **Santai**, **Normal**, atau **Pro** (card counting, evaluasi kedua ujung meja, kesadaran Kandang, dan setup 2-kartu Polo/Ceki).
- **Statistik Pemain:** Tab **Stat** di menu drawer mencatat total ronde, win-rate, menang set, streak aktif/terbaik, rincian jenis kemenangan, dan 10 hasil terakhir.
- **Kontrol Lobby & Indikator Ping:** Tamu dapat toggle **Siap Main**; Host dapat **Jadikan Host**, **Keluarkan**, dan **Rename Bot** secara inline di kursi lobby. Topbar menampilkan indikator latensi ping (`ms`) saat bermain online.
- **Aksesibilitas & Audio:** Dukungan tombol `Escape` & klik luar untuk menutup modal/drawer, `prefers-reduced-motion` untuk mengurangi animasi/partikel, serta efek suara Web Audio + BGM lounge/akustik.

## Aturan Permainan

- **4 Kursi (2 vs 2):** Pasangan satu tim duduk berhadapan (Selatan-Utara melawan Barat-Timur).
- **Siklus Balak Pembuka Set:**
  - Ronde 1 **Set 1** wajib dibuka dengan **Balak 6 (`6|6`)**.
  - Set berikutnya turun berurutan ke **Balak 5**, **4**, **3**, **2**, **1**, **0**, lalu kembali lagi ke **Balak 6** di Set 8.
- **Pilih Pembuka, Wajib Balak & Oper Partner:** Mulai Ronde 2 dalam set yang sama, tim yang memenangkan ronde sebelumnya memilih salah satu dari 2 pemainnya untuk turun duluan dan **wajib turun balak**. Jika pemain terpilih tidak memegang balak, giliran awal otomatis pindah ke **partner-nya** (wajib balak). Jika kedua partner sama-sama tidak punya balak, pemain terpilih boleh turun kartu bebas. Pembuka dapat menekan **Oper Partner** satu kali selama tidak dipakai untuk menghindari aturan wajib balak.
- **Perhitungan Skor Otomatis:**
  - `+1` **Menang Biasa:** Kartu habis di satu ujung meja.
  - `+1 / +2` **Menang Ceki:** Kartu terakhir bukan balak cocok menutup kedua ujung meja sekaligus. Jika pemain lain masih punya angka salah satu ujung tersebut, nilainya `+1` poin (Ceki Biasa); jika pemain lain sudah tidak punya lagi, nilainya `+2` poin.
  - `+2` **Menang Kandang (Buntu):** Saat pemain membuat meja kandang/buntu, pemain tersebut adu jumlah biji terkecil melawan lawan di sebelah kirinya (`1 vs 1`); yang lebih kecil mendapat `+2` poin (jika seri, pembuat kandang kalah dan lawan mendapat `+2` poin).
  - `+3` **Menang Polo:** Kartu terakhir balak cocok dengan kedua ujung meja yang bernilai kembar.
- **Target Set & Antrean Tim:**
  - Default target poin per set **10** (dapat diubah di Setup, Lobby, atau Pengaturan).
  - Opsional **Target Match Point:** saat tercapai, tim yang kalah masuk ke akhir antrean dan digantikan tim pertama di daftar antrean.

## Pengujian & CI

Jalankan pemeriksaan sintaks dan seluruh test otomatis (menggunakan `node --test` bawaan Node 22):

```bash
npm --prefix server test
# atau langsung dari root repo:
node --test tests/*.test.js
```

Workflow GitHub Actions di [.github/workflows/ci.yml](.github/workflows/ci.yml) menjalankan `npm --prefix server ci`, `node --check` pada seluruh file JS, dan seluruh test suite di setiap push/PR ke `main`.
