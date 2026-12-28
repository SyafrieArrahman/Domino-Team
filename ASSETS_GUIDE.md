# Panduan Pembuatan Aset 3D — Domino Team (Teras RT 05)

Project client 3D baru ada di folder [`client-3d/`](client-3d/) (branch `feat/3d-client`).  
Semua logika permainan (`js/rules.js`, `js/engine.js`, `js/ai.js`, `js/board.js`) serta backend multiplayer (`server/`, `cloudflare/`) **tetap dipakai ulang tanpa diubah**.

Sistem sudah dilengkapi **auto-loader `.glb`** ([`AssetSlot.tsx`](client-3d/src/scene/AssetSlot.tsx)): begitu kamu taruh file `.glb` di `client-3d/public/models/...` lalu refresh (atau klik **Aset → Scan Ulang**), model *stand-in* otomatis diganti model aslimu tanpa edit kode.

---

## 1. Workflow Tercepat (Pakai AI + Blender + Mixamo)

Untuk hasil **setara gambar referensi** (stylized Pixar/game Indonesia):

1. **Generate gambar referensi konsisten** (T-pose / A-pose, background polos, depan jelas) pakai **Gemini / ChatGPT / Midjourney**.
2. **Image-to-3D** ke mesh bertekstur PBR pakai salah satu:
   - **Tripo3D** (bagus untuk prop & karakter cepat)
   - **Meshy.ai** (bagus + ada fitur auto-retopo & auto-rig)
   - **Rodin / Hyper3D** (detail wajah & baju sangat rapi)
3. **Rapikan di Blender** (atur skala, pivot, hadap `+Z`, decimate/retopo kalau poly terlalu tinggi).
4. **Rigging & Animasi karakter** (gratis) via **Mixamo** (`mixamo.com`) — download animasi *Without Skin* lalu gabung semua Action di NLA Editor Blender.
5. **Export `.glb`** (glTF 2.0) → kompres pakai `gltf-transform` → drop ke folder `client-3d/public/models/`.

---

## 2. Standar Teknis Wajib (Biar Ringan & Pas di Meja)

| Aturan | Karakter | Environment (`teras_rt05`) | Props (klepon/kopi/kucing/dll) |
|---|---|---|---|
| **Format** | `.glb` (binary glTF 2.0) | `.glb` | `.glb` |
| **Skala** | `1 unit = 1 meter` (tinggi ±1.5–1.7m, duduk disesuaikan di Blender/manifest) | `1 unit = 1 meter` | `1 unit = 1 meter` (prop meja lebar ±0.25–0.55m) |
| **Pivot / Origin** | Di tengah telapak kaki / pantat (`Y = 0`) | Di lantai teras (`Y = 0`) | Di **bagian bawah** benda (`Y = 0`) agar nempel rapi di meja |
| **Arah hadap** | Menghadap **`+Z`** | Menghadap **`+Z`** (ke arah kamera) | Menghadap **`+Z`** |
| **Budget Segitiga** | `8k – 20k tris` per karakter | `25k – 60k tris` | `1k – 6k tris` per prop |
| **Ukuran Tekstur** | Max `1024×1024` (WebP/JPEG) | Max `2048×2048` (atau baked AO) | Max `512×512` – `1024×1024` |
| **Ukuran File** | `< 2 MB` per `.glb` | `< 6 MB` | `< 500 KB` – `1 MB` |

> **Khusus `meja_domino.glb`:** Letakkan **permukaan atas taplak meja tepat di `Y = 0`** dan tengah meja di `(0, 0, 0)` dengan lebar area main hijau sekitar `3.64m × 3.64m`, supaya kartu domino 3D otomatis menempel persis di atas taplak!

---

## 3. Daftar Slot File `.glb`

Semua path diatur di [`client-3d/public/models/manifest.json`](client-3d/public/models/manifest.json).

### Karakter (`client-3d/public/models/characters/`)
- `nisa.glb` — Kursi kiri (perempuan rambut bob pendek hitam, hoodie hijau motif polkadot putih)
- `kakek_darmo.glb` — Kursi atas/partner (kakek rambut & jenggot putih, kacamata bulat, kaos polo merah)
- `rudi.glb` — Kursi kanan (cowok rambut hitam spiky, kaos belang oranye-hitam)
- `player_hands.glb` *(opsional)* — Sepasang tangan *first-person* untuk memegang kipas kartu

### Environment (`client-3d/public/models/environment/`)
- `teras_rt05.glb` — Teras rumah Indonesia malam hari (lantai keramik jadul biru-abu, dinding krem, pintu terbuka ke ruang tamu hangat dengan sofa coral & TV, pagar putih, papan **"KETUA RT 05"**, pot tanaman)
- `pohon_pisang.glb` — Pohon pisang berbuah (dipakai otomatis di kiri & kanan)
- `lampu_jalan.glb` — Tiang lampu gang malam

### Props (`client-3d/public/models/props/`)
- `meja_domino.glb` — Meja kayu kotak + taplak hijau motif bunga/bintang khas Indonesia
- `klepon.glb` — Piring keramik putih lis biru berisi tumpukan klepon hijau tabur kelapa
- `kopi_susu.glb` — Cangkir kopi susu pastel toska + tatakan krem
- `kopi_tubruk.glb` — Cangkir kecil putih isi kopi hitam
- `es_susu.glb` — Gelas tinggi es susu + sedotan merah
- `es_jeruk.glb` — Gelas tinggi es jeruk + sedotan hijau
- `kucing.glb` — Kucing kampung abu-abu duduk santai
- `sangkar_burung.glb` — Sangkar burung bambu gantung

---

## 4. Prompt AI Siap Pakai

Gunakan **Image Generator** dulu (rasio `1:1`, background putih polos), lalu masukkan hasilnya ke **Meshy / Tripo3D / Rodin**:

### Style Prefix (tempel di awal semua prompt biar seragam!)
```text
Stylized 3D game character render, soft Pixar-like proportions, slightly oversized expressive head, smooth matte-satin PBR materials, Indonesian neighborhood cozy vibe, clean silhouette, neutral studio lighting, plain white background, no text, no watermark
```

### Karakter (tambahkan `full body A-pose, front view`)
- **Nisa (`nisa.glb`):**
  > `Young Indonesian woman, friendly warm smile, short glossy black bob hair, wearing emerald green zip hoodie with white polka dots, dark pants, full body A-pose, front view, stylized 3D game character, plain white background`
- **Kakek Darmo (`kakek_darmo.glb`):**
  > `Elderly Indonesian grandfather, warm friendly smile, combed silver-white hair, round wire-frame glasses, neat white mustache and goatee beard, wearing coral-red collared polo shirt, dark trousers, full body A-pose, front view, stylized 3D game character, plain white background`
- **Rudi (`rudi.glb`):**
  > `Cheerful young Indonesian man, spiky black hair, expressive eyebrows, wearing orange and black horizontal striped t-shirt, dark jeans, full body A-pose, front view, stylized 3D game character, plain white background`

### Props & Environment
- **Piring Klepon (`klepon.glb`):**
  > `Stylized 3D game prop, white ceramic plate with thin blue rim holding a small pyramid of glossy green Indonesian klepon rice cakes dusted with grated white coconut, clean studio background, PBR textures`
- **Kopi Susu (`kopi_susu.glb`):**
  > `Stylized 3D game prop, pastel teal ceramic coffee cup on a cream saucer filled with frothy caramel kopi susu latte foam, clean studio background, PBR textures`
- **Kucing Kampung (`kucing.glb`):**
  > `Stylized 3D game prop, cute grey striped tabby cat sitting upright looking forward calmly, soft fur stylized sculpt, clean white background`
- **Pohon Pisang (`pohon_pisang.glb`):**
  > `Stylized 3D tropical banana tree with thick curved green-brown trunk, large arching banana leaves, one hanging bunch of yellow bananas with dark maroon banana blossom, isolated on white background, game-ready`
- **Sangkar Burung (`sangkar_burung.glb`):**
  > `Stylized 3D traditional Indonesian bamboo round hanging birdcage with wooden base, dome top, and small brown songbird perched inside, isolated on white background`

---

## 5. Nama Animasi Mixamo yang Didukung Otomatis

`AssetSlot.tsx` otomatis mencocokkan nama clip (case-insensitive, substring match). Beri nama **Action / NLA Track** di Blender seperti ini:

| Nama Clip | Diputar Saat | Rekomendasi Mixamo |
|---|---|---|
| `idle` | Menunggu / diam | `Sitting Idle` |
| `think` | Sedang giliran mikir | `Sitting Rubbing Arm` / `Thinking` |
| `play` | Menurunkan kartu biasa | `Sitting Gesture` / `Dealing` |
| `banting` | Membanting kartu / balak | `Angry Gesture` / `Table Slam` (cut tangan) |
| `pass` | Lewat (tidak punya kartu) | `Sitting Disbelief` / `Head Shake` |
| `celebrate` | Menang ronde / set | `Sitting Clap` / `Cheering` |
| `laugh` | Merespons Sapa / chat | `Sitting Laughing` |

**Tips Mixamo + Blender:**
1. Upload `.fbx` / `.obj` karakter ke Mixamo → autorig.
2. Download `Sitting Idle` (With Skin) sebagai base, lalu animasi lain **Without Skin**.
3. Di Blender, import semua `.fbx`, pindah ke **NLA Editor**, rapikan nama track sesuai tabel di atas.
4. **File → Export → glTF 2.0 (`.glb`)**: centang `Selected Objects`, `Include: Punctual Lights (off)`, `Animation (on)`, `Apply Modifiers (on)`.

---

## 6. Kompresi `.glb` Sebelum Masuk ke Repo

Install sekali:
```bash
npm i -g @gltf-transform/cli
```

Kompres setiap file (mengecilkan ukuran 60–85% dengan tekstur WebP + meshopt/Draco):
```bash
gltf-transform optimize input.glb output.glb --texture-compress webp --texture-size 1024
```

---

## 7. Cara Preview & Debug Aset

```bash
cd client-3d
npm run dev
```
Lalu buka:
- **Game normal:** `http://localhost:5173`
- **Langsung buka Inspector Aset:** `http://localhost:5173/?debug=1`
- **Kamera Orbit bebas:** `http://localhost:5173/?cam=orbit&debug=1`

Di panel **Aset** kamu bisa:
- Lihat status setiap slot (`LOADED` vs `STAND-IN`) dan daftar *animation clips* yang terbaca
- Klik **Scan Ulang** setelah mengganti file `.glb`
- Klik tombol **idle / play / banting / pass / celebrate** untuk mengetes animasi karakter
- Sesuaikan posisi / rotasi / skala langsung di [`client-3d/public/models/manifest.json`](client-3d/public/models/manifest.json)
