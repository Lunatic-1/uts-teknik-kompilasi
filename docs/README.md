# Compiler Mini — Versi Web (UTS Teknik Kompilasi)

Port JavaScript dari `app.py` (Tkinter) agar bisa di-hosting di **GitHub Pages**.
Seluruh kompilasi berjalan di browser — tanpa server, tanpa database.

## Isi

- `index.html` — halaman utama
- `style.css` — tema gelap (sama seperti tema "Gelap" di `app.py`)
- `compiler.js` — mesin kompilasi: lexer, parser recursive descent, analisis
  semantik, three-address code, optimizer, kode target, simulator TAC
- `app.js` — logika UI (tab tahap, contoh, tombol Kompilasi/Bersih)
- `test.js` — uji otomatis (Node.js) yang membandingkan hasil JS dengan `app.py`

## Data dummy

7 contoh program bawaan (sama seperti `EXAMPLES` di `app.py`) sudah dimuat
sebagai pilihan di dropdown. Pengguna juga bisa mengetik kode sendiri di editor.

## Verifikasi

`node test.js` membandingkan hasil kompilasi JS dengan Python untuk ketujuh
contoh + 1 program sampel + 3 kasus tepi: **171 pemeriksaan, 0 perbedaan**
(teks tiap tahap, status, dan detail identik dengan versi desktop).

## Jalankan lokal

Buka `index.html` langsung di browser (klik dua kali) — tidak perlu server.

## Deploy ke GitHub Pages

1. Salin keempat file (`index.html`, `style.css`, `compiler.js`, `app.js`)
   ke repo `uts-teknik-kompilasi` (root, atau folder `docs/`).
2. Di GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**,
   pilih branch `main` dan folder `/` (atau `/docs` kalau pakai folder docs).
3. Tunggu ~1 menit, buka `https://lunatic-1.github.io/uts-teknik-kompilasi/`.
