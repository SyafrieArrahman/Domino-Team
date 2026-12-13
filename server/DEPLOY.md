# Deploy Domino Team Server ke VPS

Server backend di folder `server/` menangani static web files sekaligus WebSocket room multiplayer (`/ws`) dalam **1 port** (default `3001`).

## 1. Persiapan VPS (Ubuntu / Debian)
Pastikan Node.js 18+ sudah terpasang:
```bash
node -v
```

Clone atau pull repo di VPS, lalu install dependencies:
```bash
cd Domino-Team/server
npm install --omit=dev
```

Jalankan langsung untuk uji coba:
```bash
PORT=3001 npm start
```
Cek health endpoint: `curl http://localhost:3001/health` → `{"status":"ok","rooms":0}`.

## 2. Jalankan Permanen dengan PM2
```bash
npm install -g pm2
cd Domino-Team/server
PORT=3001 pm2 start index.js --name domino-team
pm2 save
pm2 startup
```

## 3. Reverse Proxy + HTTPS (Pilih Salah Satu)

### Opsi A: Caddy (Otomatis HTTPS & WebSocket)
Isi `/etc/caddy/Caddyfile`:
```caddy
domino.domainkamu.com {
    reverse_proxy 127.0.0.1:3001
}
```
Lalu `sudo systemctl reload caddy`. Langsung akses `https://domino.domainkamu.com` — WebSocket otomatis memakai `wss://domino.domainkamu.com/ws`.

### Opsi B: Nginx + Certbot
```nginx
server {
    listen 80;
    server_name domino.domainkamu.com;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 86400;
    }
}
```
Aktifkan SSL dengan: `sudo certbot --nginx -d domino.domainkamu.com`.

## 4. Pakai Frontend GitHub Pages + Backend VPS
Jika UI dibuka dari GitHub Pages (`https://user.github.io/Domino-Team/`), buka tab **Mabar Online** → isi **Server VPS URL** dengan `wss://domino.domainkamu.com/ws`, atau bagikan link invite dari lobby yang otomatis menyertakan parameter `?room=KODE&server=wss://...`.
