# Domino Team — 2 vs 2

Game kartu **Domino Team 2 vs 2** interaktif bergaya meja felt emerald & emas — mendukung **Mode Solo (vs Bot AI)** dan **Mabar Online (2–4 Pemain + Auto Bot AI)** lewat server WebSocket VPS.

## Cara Menjalankan

### 1. Mode Solo (Offline / GitHub Pages)
Buka [index.html](index.html) langsung di browser.

### 2. Mode Mabar Online (Server VPS)
Server backend berada di [server/](server/) (1 port untuk static web + WebSocket `/ws`):

```bash
cd server
npm install
PORT=3001 npm start
```

Lalu buka `http://localhost:3001` (atau domain VPS setelah dipasang reverse proxy HTTPS seperti di [server/DEPLOY.md](server/DEPLOY.md)).
- Masuk tab **Mabar Online**, isi nama pemain, lalu klik **Buat Room Mabar**.
- Bagikan **Kode Room** (6 karakter) atau klik **Salin Link Invite** agar teman langsung gabung.
- Pilih kursi **Tim A** atau **Tim B** di lobby. Kursi kosong otomatis dijalankan **Bot AI**.

### 3. Deploy Server Mabar Gratis di Render.com (Tanpa VPS)
Repo ini sudah menyertakan Blueprint [render.yaml](render.yaml) (region **Singapore**, plan **Free**):
1. Login ke [render.com](https://render.com) menggunakan akun GitHub.
2. Klik **New + → Blueprint**, lalu pilih repo `SyafrieArrahman/Domino-Team` dan klik **Apply**.
3. Setelah deploy selesai (hijau / Live), salin URL Render kamu (contoh: `https://domino-team-server.onrender.com`).
4. Buka game di GitHub Pages → tab **Mabar Online** → klik **⚙ Server** → tempel URL tersebut (otomatis diubah ke `wss://.../ws`), atau isi `DEFAULT_CLOUD_WS_URL` di `js/multiplayer.js` supaya permanen untuk semua pemain.

## Aturan Permainan

- **4 Kursi (2 vs 2):** Pasangan satu tim duduk berhadapan (Selatan-Utara melawan Barat-Timur).
- **Siklus Balak Pembuka Set:**
  - Ronde 1 **Set 1** wajib dibuka dengan **Balak 6 (`6|6`)**.
  - Set berikutnya turun berurutan ke **Balak 5**, **4**, **3**, **2**, **1**, **0**, lalu kembali lagi ke **Balak 6** di Set 8.
- **Pilih Pemain Turun Duluan:** Mulai Ronde 2 dalam set yang sama, tidak ada balak wajib. Tim yang memenangkan ronde sebelumnya berhak memilih salah satu dari 2 pemainnya untuk turun duluan dengan kartu bebas.
- **Perhitungan Skor Otomatis:**
  - `+1` **Menang Biasa:** Kartu habis di satu ujung meja.
  - `+1 / +2` **Menang Ceki:** Kartu terakhir bukan balak cocok menutup kedua ujung meja sekaligus. Jika pemain lain masih punya angka salah satu ujung tersebut, nilainya `+1` poin (Ceki Biasa); jika pemain lain sudah tidak punya lagi, nilainya `+2` poin.
  - `+2` **Menang Kandang (Buntu):** Saat pemain membuat meja kandang/buntu, pemain tersebut adu jumlah biji terkecil melawan lawan di sebelah kirinya (`1 vs 1`); yang lebih kecil mendapat `+2` poin (jika seri, pembuat kandang kalah dan lawan mendapat `+2` poin).
  - `+3` **Menang Polo:** Kartu terakhir balak cocok dengan kedua ujung meja yang bernilai kembar.
- **Target Set & Antrean Tim:**
  - Default target poin per set **10** (dapat diubah di Setup, Lobby, atau Pengaturan).
  - Opsional **Target Match Point:** saat tercapai, tim yang kalah masuk ke akhir antrean dan digantikan tim pertama di daftar antrean.
