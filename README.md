# Lab 09 - Memecah Aplikasi Menjadi Microservices

**Nama:** Efraim Melvyn Rafelino Lahai
**NIM:** 5803024009
**Proyek:** Marketplace UMKM Lokal
**Jenis tugas:** Individu

Aplikasi toko monolit kecil (produk + pesanan) dipecah menjadi dua service dengan data masing-masing, dihubungkan lewat HTTP dengan timeout dan penanganan error, lalu dipasang di belakang API gateway dari Lab 08. Pemecahan yang sama dipetakan ke sistem proyek pada bagian [Penerapan ke Proyek](#penerapan-ke-proyek).

## Arsitektur

![Diagram arsitektur setelah dipecah](docs/arsitektur-lab09.png)

Sebelum: satu proses (`:3000`) dengan array `products` dan `orders` di memori yang sama, dan `POST /orders` mengubah stok produk secara langsung. Sesudah: klien hanya mengenal gateway di port `8080`.

| Path di gateway | Diteruskan ke | Data yang dimiliki | Keterangan |
|---|---|---|---|
| `/product-service/*` | product-service `http://localhost:3000` | `products` | Pemilik tunggal data produk dan stok |
| `/order-service/*` | order-service `http://localhost:3001` | `orders` | Pemilik tunggal data pesanan; wajib header `X-API-Key` |
| path lain | - | - | `404` JSON |

Prefix dihapus dengan `pathRewrite`, jadi `/product-service/products` sampai di service sebagai `/products`.

### Batas service

| Bagian monolit | Dimiliki oleh | Catatan |
|---|---|---|
| Array `products`, `GET /products*` | product-service | Pemilik tunggal data produk dan stok |
| Array `orders`, `GET/POST /orders` | order-service | Pemilik tunggal data pesanan |
| `p.stock -= qty` di dalam `POST /orders` | product-service | Titik ikatan: order tidak boleh mengubah stok langsung, jadi dipanggil endpoint baru `POST /products/:id/reserve` lewat HTTP (timeout 2 detik, gagal menjadi `503`) |
| `productName` dan `total` di pesanan | order-service (salinan) | Pesanan menyimpan salinan nama dan harga saat transaksi, agar riwayat tetap benar walau harga produk berubah |

Aturan utama: order-service tidak punya data produk. Jika butuh stok atau harga, ia bertanya lewat API product-service.

## Struktur Folder

```text
.
├── gateway/                 # gateway Lab 08: routing, rate limit, API key
│   ├── gateway.js
│   └── .env.example
├── product-service/         # port 3000, data: products
│   └── product-service.js
├── order-service/           # port 3001, data: orders
│   └── order-service.js
├── smoke-test.js            # uji end-to-end lewat gateway
├── postman/                 # koleksi Postman
└── docs/
    └── arsitektur-lab09.png # diagram hasil pemecahan (sumber: arsitektur-lab09.svg)
```

## Cara Menjalankan

Butuh Node.js 18+ (untuk `fetch` dan `AbortSignal.timeout` bawaan).

```bash
# instal dependensi
cd product-service && npm install && cd ..
cd order-service && npm install && cd ..
cd gateway && npm install && cd ..

# konfigurasi gateway: salin lalu isi API_KEY
cp gateway/.env.example gateway/.env
```

Jalankan tiga proses di tiga terminal terpisah:

```bash
cd product-service && node product-service.js   # port 3000
cd order-service && node order-service.js       # port 3001
cd gateway && node gateway.js                   # port 8080
```

Uji end-to-end. Skrip mengirim header `X-API-Key` dari variabel lingkungan `API_KEY`:

```bash
node --env-file=gateway/.env smoke-test.js      # Node 20.6+, memakai API_KEY dari gateway/.env
```

Di PowerShell dengan Node 18: `$env:API_KEY="<isi key>"; node smoke-test.js`.

Data hanya di memori. Hentikan lalu jalankan ulang product-service untuk mengembalikan stok ke data awal.

## Endpoint

| Method | Lewat gateway | Header | Hasil |
|---|---|---|---|
| GET | `/product-service/products` | - | `200` daftar produk |
| GET | `/product-service/products/:id` | - | `200`, atau `404` |
| POST | `/product-service/products/:id/reserve` | `Content-Type: application/json` | `200`, `400`, `404`, atau `409`; body `{"qty": 1}` |
| GET | `/order-service/orders` | `X-API-Key` | `200` daftar pesanan |
| POST | `/order-service/orders` | `X-API-Key`, `Content-Type: application/json` | `201`, `400`, `404`, `409`, atau `503`; body `{"productId": 1, "qty": 2}` |

Error dari product-service (`404` produk tidak ada, `409` stok tidak cukup) diteruskan order-service apa adanya. Jika product-service tidak dapat dihubungi atau tidak menjawab dalam 2 detik, order-service membalas `503`.

Koleksi Postman ada di [postman/lab09-microservices.postman_collection.json](postman/lab09-microservices.postman_collection.json). Setelah import, isi variabel koleksi `apiKey` sama dengan `API_KEY` di `gateway/.env`.

## Pengujian

### Kesamaan dengan monolit

Urutan yang sama dengan langkah 01 menghasilkan hasil yang sama di kedua versi: `POST /orders` dengan `{"productId":1,"qty":2}` membalas `201` dengan `productName: "Keyboard Mekanik"` dan `total: 900000`, dan stok produk 1 turun dari 10 menjadi 8.

### Smoke test lewat gateway

```text
$ node --env-file=gateway/.env smoke-test.js
jumlah produk: 3
stok produk 1 sebelumnya: 10
buat order: 201 {
  id: 1,
  productId: 1,
  productName: 'Keyboard Mekanik',
  qty: 2,
  total: 900000,
  createdAt: '2026-10-28T09:14:38.121Z'
}
stok produk 1 sekarang: 8
HASIL: LULUS
```

Skrip keluar dengan kode `1` dan mencetak `HASIL: GAGAL` jika jumlah produk bukan 3, status order bukan `201`, atau stok tidak berkurang sebesar `qty`. Tanpa `API_KEY`, gateway menjawab `401` dan skrip melaporkan `GAGAL`.

### Penanganan error lewat gateway

```text
GET  /order-service/orders  tanpa X-API-Key       -> 401 {"error":"Unauthorized"}
POST /order-service/orders  productId 99          -> 404 {"error":"Produk tidak ditemukan"}
POST /order-service/orders  qty 999               -> 409 {"error":"Stok tidak cukup"}
POST /order-service/orders  qty 0                 -> 400 {"error":"productId dan qty harus bilangan bulat > 0"}
```

### Uji kegagalan service (langkah 06)

Dijalankan berurutan lewat gateway dengan `X-API-Key`:

```text
1. product-service dimatikan
   POST /order-service/orders {"productId":1,"qty":2}
   -> 503 {"error":"product-service tidak tersedia, coba lagi nanti"}   (balasan dalam ~0,02 detik)

2. product-service masih mati
   GET /order-service/orders
   -> 200 [ {"id":1,"productId":1,"productName":"Keyboard Mekanik","qty":2,"total":900000,...} ]

3. product-service dinyalakan kembali
   POST /order-service/orders {"productId":1,"qty":2}
   -> 201 {"id":2,"productId":1,"productName":"Keyboard Mekanik","qty":2,"total":900000,...}
   GET /product-service/products/1
   -> 200 {"id":1,...,"stock":8}     (stok kembali ke data awal 10 lalu dikurangi 2, karena data hanya di memori)
```

Pada monolit, langkah 2 mustahil karena semua bagian mati bersama.

### Uji timeout (opsional)

Pada salinan sementara product-service, ditambahkan `await new Promise(r => setTimeout(r, 5000));` sebelum `p.stock -= qty` di endpoint `reserve` (baris ini sudah dihapus lagi):

```text
POST /order-service/orders {"productId":2,"qty":3}
-> 503 {"error":"product-service tidak tersedia, coba lagi nanti"}   (balasan setelah ~2,0 detik)
GET localhost:3000/products/2 sesudah 503 diterima  -> stock 22 (semula 25)
GET /order-service/orders                           -> tidak ada pesanan baru
```

order-service sudah menyerah pada detik ke-2, tetapi product-service tetap menyelesaikan `reserve` beberapa detik kemudian: stok berkurang 3 tanpa pesanan yang tercatat. Ini contoh nyata untuk pertanyaan (b) pada refleksi.

## Penerapan ke Proyek

Pemetaan fitur dan data sistem Marketplace UMKM Lokal ke empat service: Catalog, Order, Payment, dan Auth. Setiap service memiliki databasenya sendiri (database per service), dan Order Service tidak membaca tabel milik service lain. Bentuk API di bawah berupa REST seperti pada lab ini; pada proyek akhir, Catalog memakai GraphQL sesuai rancangan.

| Service | Data yang dimiliki | API yang ditawarkan | Satu tempat service lain memanggilnya |
|---|---|---|---|
| Catalog / Product | produk, harga, stok, toko penjual | `GET /products`, `GET /products/:id`, `POST /products` (seller), `POST /products/:id/reserve` | Order Service memanggil `POST /products/:id/reserve` saat pembeli membuat pesanan, supaya stok hanya diubah oleh pemilik datanya |
| Order | pesanan, item pesanan beserta salinan nama dan harga saat transaksi, status (`PENDING_PAYMENT`, `PAID`) | `POST /orders`, `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id/status` | Payment Service memanggil `PATCH /orders/:id/status` untuk mengubah status menjadi `PAID` setelah webhook Midtrans diterima (di lab 10 diganti event `payment.succeeded`) |
| Payment | transaksi pembayaran, ID transaksi Midtrans, status pembayaran | `POST /payments`, `POST /payments/webhook` (dipanggil Midtrans), `GET /payments/:orderId` | Order Service memanggil `POST /payments` setelah pesanan dibuat untuk membuat tagihan |
| Auth | akun pengguna (pembeli, seller, partner), hash password, peran | `POST /auth/register`, `POST /auth/login`, `GET /auth/jwks` | Gateway memanggil `GET /auth/jwks` untuk mendapat kunci publik pemverifikasi JWT, sehingga Auth Service tidak perlu ditanya pada setiap request |

## Refleksi

Karena order-service memiliki data pesanannya sendiri, riwayat pesanan tetap dapat ditampilkan saat product-service mati; yang gagal hanya pembuatan pesanan baru, itu pun dengan `503` dan pesan yang jelas, sehingga kerusakan terbatas pada satu fitur dan tidak menjatuhkan seluruh sistem seperti pada monolit. Jika stok sudah dikurangi lewat `reserve` tetapi pembuatan pesanan gagal sesudahnya, stok berkurang tanpa pesanan yang menjadi alasannya, sehingga barang tampak lebih sedikit dari yang sebenarnya dan data kedua service tidak lagi konsisten. Hal ini terjadi pada uji timeout: order-service membalas `503` setelah sekitar 2 detik, tetapi product-service tetap menyelesaikan `reserve` beberapa detik kemudian sehingga stok berkurang 3 tanpa pesanan tercatat. Perbaikannya memerlukan langkah kompensasi, misalnya endpoint untuk mengembalikan stok, atau alur asinkron dengan message queue seperti di lab 10. Harga yang dibayar dibanding monolit adalah kompleksitas: panggilan jaringan dapat lambat atau gagal sehingga perlu timeout dan penanganan error, tidak ada lagi satu transaksi yang mengubah stok dan pesanan sekaligus, dan lebih banyak proses yang harus dijalankan, diuji, dan dipantau.
