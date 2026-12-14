# Lab Teknik Kompilasi

Compiler mini untuk bahasa sederhana, dijalankan di browser.
Program ini pengembangan dari `app.py` di repo ini.

Sebelum dikompilasi, input diperiksa dulu dari pola serangan
(SQL injection, XSS, command injection, dan lain-lain). Kalau mode IPS
aktif, input yang berisiko tinggi tidak diteruskan ke tahap kompilasi.

Tahap kompilasinya: analisis leksikal, parsing, analisis semantik,
kode antara (TAC), optimasi, dan kode target. Di bagian optimasi ada
constant folding, CSE, strength reduction, dan penghapusan kode yang
tidak terpakai.

## Cara menjalankan

Buka `index.html` di browser, atau lewat GitHub Pages repo ini.
Tidak perlu server dan tidak perlu install apa-apa, karena semua
kode (HTML, CSS, JavaScript) ada di satu berkas `index.html`.

File `compiler.js`, `app.js`, dan `style.css` adalah versi web
sebelumnya dan sudah tidak dipakai oleh `index.html` yang sekarang.

## Catatan

Bahasa yang didukung masih terbatas: `int`, `float`, penugasan,
`print(...)`, operator `+ - * /`, tanda kurung, dan komentar `//`.
Pemeriksaan keamanannya memakai pola yang sudah ditentukan
(signature), jadi hanya untuk pembelajaran, bukan untuk sistem
sebenarnya. Ide pemeriksaan keamanan di tahap awal saya dapat setelah
membandingkan dengan program Nawfal Krisna, lalu saya buat ulang
menyesuaikan compiler ini.
