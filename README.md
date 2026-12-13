# Domino Team — 2 vs 2

Game kartu **Domino Team 2 vs 2** interaktif lengkap dengan papan skor meja felt emerald & emas. Buka `index.html` langsung di browser atau jalankan lewat server statis.

## Aturan Permainan

- **4 Kursi (2 vs 2):** Kamu (Selatan) berpasangan dengan Partner AI (Utara) melawan 2 Pemain AI Tim B (Barat & Timur).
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
  - Default target poin per set **10** (dapat diubah di Setup atau Pengaturan).
  - Opsional **Target Match Point:** saat tercapai, tim yang kalah masuk ke akhir antrean dan digantikan tim pertama di daftar antrean.
