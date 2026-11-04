# Toko Microservices - Lab 09 dan Lab 10

**Nama:** Efraim Melvyn Rafelino Lahai
**NIM:** 5803024009
**Proyek:** Marketplace UMKM Lokal
**Jenis tugas:** Individu

**Lab 09:** aplikasi toko monolit kecil (produk + pesanan) dipecah menjadi dua service dengan data masing-masing, dihubungkan lewat HTTP dengan timeout dan penanganan error, lalu dipasang di belakang API gateway dari Lab 08. Pemetaan ke proyek ada di [Penerapan ke Proyek (Lab 09)](#penerapan-ke-proyek-lab-09).

**Lab 10:** order-service menerbitkan event `order.created` ke RabbitMQ dan notification-service mengonsumsinya, sehingga komunikasi yang tidak harus selesai saat itu juga berjalan asinkron. Lihat [Lab 10 - Komunikasi via Message Queue](#lab-10---komunikasi-antar-service-via-message-queue). Kondisi akhir Lab 09 ditandai dengan tag `lab-09`.

## Arsitektur

![Diagram arsitektur: komunikasi sinkron (HTTP) dan asinkron (RabbitMQ)](docs/arsitektur-lab10.png)

Diagram menunjukkan kedua jenis komunikasi: panah biru adalah panggilan HTTP sinkron (Lab 09), panah oranye adalah event lewat RabbitMQ (Lab 10).

Sebelum dipecah (Lab 09): satu proses (`:3000`) dengan array `products` dan `orders` di memori yang sama, dan `POST /orders` mengubah stok produk secara langsung. Sesudah: klien hanya mengenal gateway di port `8080`.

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
├── order-service/           # port 3001, data: orders, producer event
│   └── order-service.js
├── notification-service/    # consumer event order.created (Lab 10)
│   └── notification-service.js
├── smoke-test.js            # uji end-to-end lewat gateway
├── postman/                 # koleksi Postman
└── docs/
    └── arsitektur-lab10.png # diagram arsitektur (sumber: arsitektur-lab10.svg)
```

## Cara Menjalankan

Butuh Node.js 18+ (untuk `fetch` dan `AbortSignal.timeout` bawaan).

```bash
# instal dependensi
cd product-service && npm install && cd ..
cd order-service && npm install && cd ..
cd notification-service && npm install && cd ..
cd gateway && npm install && cd ..

# konfigurasi gateway: salin lalu isi API_KEY
cp gateway/.env.example gateway/.env
```

Jalankan RabbitMQ (Lab 10), dashboard di http://localhost:15672 (user `guest`, password `guest`):

```bash
docker run -d --name rabbit -p 5672:5672 -p 15672:15672 rabbitmq:3-management
```

Jalankan empat proses di terminal terpisah. Jalankan consumer lebih dulu agar antreannya sudah terikat ke exchange sebelum ada event:

```bash
cd notification-service && node notification-service.js   # consumer, antrean notification-queue
cd product-service && node product-service.js             # port 3000
cd order-service && node order-service.js                 # port 3001
cd gateway && node gateway.js                             # port 8080
```

Alamat broker dibaca dari variabel lingkungan `AMQP_URL` (bawaan `amqp://localhost`); tidak ada kredensial broker di repository.

Uji end-to-end. Skrip mengirim header `X-API-Key` dari variabel lingkungan `API_KEY`:

```bash
node --env-file=gateway/.env smoke-test.js      # Node 20.6+, memakai API_KEY dari gateway/.env
```

Di PowerShell dengan Node 18: `$env:API_KEY="<isi key>"; node smoke-test.js`.

Data hanya di memori. Hentikan lalu jalankan ulang product-service untuk mengembalikan stok ke data awal. Nomor pesanan di order-service juga kembali ke 1 saat order-service dijalankan ulang, jadi jalankan ulang notification-service juga agar daftar `messageId` yang sudah diproses tidak salah menganggap pesanan baru sebagai duplikat.

## Endpoint

| Method | Lewat gateway | Header | Hasil |
|---|---|---|---|
| GET | `/product-service/products` | - | `200` daftar produk |
| GET | `/product-service/products/:id` | - | `200`, atau `404` |
| POST | `/product-service/products/:id/reserve` | `Content-Type: application/json` | `200`, `400`, `404`, atau `409`; body `{"qty": 1}` |
| GET | `/order-service/orders` | `X-API-Key` | `200` daftar pesanan |
| POST | `/order-service/orders` | `X-API-Key`, `Content-Type: application/json` | `201`, `400`, `404`, `409`, atau `503`; body `{"productId": 1, "qty": 2}` |

Error dari product-service (`404` produk tidak ada, `409` stok tidak cukup) diteruskan order-service apa adanya. Jika product-service tidak dapat dihubungi atau tidak menjawab dalam 2 detik, order-service membalas `503`.

Event `order.created` tidak mengubah API di atas: order tetap dibalas `201` tanpa menunggu consumer.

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

## Lab 10 - Komunikasi Antar Service via Message Queue

order-service menerbitkan event ke exchange `orders` (tipe `fanout`, durable) tanpa tahu siapa yang mendengarkan dan tanpa menunggu mereka. notification-service mengikat antrean `notification-queue` ke exchange itu dan mengonsumsi pesannya. Antrean dan exchange `durable: true`, pesan diterbitkan dengan `persistent: true`.

Event `order.created`, dengan `messageId` = `order-{id}`:

```json
{
  "type": "order.created",
  "data": { "id": 1, "productId": 1, "productName": "Keyboard Mekanik", "qty": 2, "total": 900000, "createdAt": "2026-11-04T10:23:30.000Z" }
}
```

Consumer menerima nama antrean sebagai argumen (bawaan `notification-queue`) dan opsi `--crash` untuk uji pengiriman ulang. Contoh: `node notification-service.js audit-queue`.

### Pengujian Lab 10

Semua pengujian dijalankan lewat gateway dengan `X-API-Key`.

**Alur normal.** Order dibalas `201` dalam hitungan milidetik; consumer mencetak email sekitar 1 detik kemudian (simulasi pengiriman), jadi balasan ke klien tidak menunggu consumer:

```text
POST /order-service/orders {"productId":1,"qty":2}   -> 201
[notification-queue] email terkirim: pesanan #1 Keyboard Mekanik x2
```

**Consumer mati (decoupling).** notification-service dimatikan, tiga order dikirim. Semuanya tetap `201` (0,007 sampai 0,027 detik). Antrean menahan pesannya; setelah consumer dinyalakan, ketiganya diproses berurutan:

```text
dashboard / API: notification-queue  ready=3  unacked=0
[notification-queue] menunggu pesan...
[notification-queue] email terkirim: pesanan #2 Mouse Wireless x1
[notification-queue] email terkirim: pesanan #3 Mouse Wireless x1
[notification-queue] email terkirim: pesanan #4 Mouse Wireless x1
dashboard / API: notification-queue  ready=0  unacked=0
```

Bukti: dashboard saat consumer mati (Ready = 3) dan log consumer setelah dinyalakan kembali.

![Dashboard: notification-queue Ready = 3](docs/bukti-1-dashboard-ready-3.png)

![Log consumer setelah dinyalakan kembali](docs/bukti-2-log-consumer-setelah-menyala.png)

**Competing consumers.** Dua consumer pada antrean yang sama, enam order beruntun. Setiap pesan hanya diproses satu consumer, jadi bebannya dibagi:

```text
consumer A: pesanan #5, #7, #9
consumer B: pesanan #6, #8, #10
```

**Pub/Sub.** Satu consumer di `notification-queue` dan satu di `audit-queue` (keduanya terikat ke exchange `orders`). Tiga order dikirim, dan setiap antrean menerima salinan yang sama:

```text
[notification-queue] pesanan #11, #12, #13
[audit-queue]        pesanan #11, #12, #13
```

Perbedaannya: pada competing consumers satu antrean dibaca banyak consumer dan tiap pesan diproses sekali (pembagian beban); pada pub/sub setiap antrean mendapat salinan semua pesan (tiap service yang berkepentingan menerima event yang sama).

**Pengiriman ulang dan idempotensi.** Semua consumer dihentikan, lalu satu dijalankan dengan `--crash`. Satu order dikirim:

```text
[notification-queue] email terkirim: pesanan #14 Monitor 24 inci x1
crash sebelum ack!
dashboard / API: notification-queue  ready=1  unacked=0        (pesan kembali ke antrean)
```

Consumer biasa dinyalakan; pesan yang sama dikirim ulang dan email tercetak untuk kedua kalinya, karena daftar `processed` di memori hilang saat proses mati:

```text
[notification-queue] email terkirim: pesanan #14 Monitor 24 inci x1
dashboard / API: notification-queue  ready=0  unacked=0
```

Bukti: log uji `--crash` dengan email terkirim dua kali.

![Log uji --crash: email terkirim dua kali](docs/bukti-3-log-crash-email-dua-kali.png)

Broker menjamin pesan sampai setidaknya sekali (at-least-once), bukan tepat sekali. Consumer harus idempotent, dan catatan "sudah diproses" harus disimpan di penyimpanan yang tahan restart, bukan di memori.

**RabbitMQ mati saat order dibuat.** Setelah `docker stop rabbit`, `POST /order-service/orders` tetap dibalas `201`, tetapi order-service mencatat `channel tidak tersedia, event TIDAK terkirim: 15`. Setelah RabbitMQ menyala kembali, order-service tersambung ulang otomatis, namun event pesanan #15 tidak pernah sampai ke consumer. Ini dasar jawaban pertanyaan (a) pada refleksi.

## Penerapan ke Proyek (Lab 09)

Pemetaan fitur dan data sistem Marketplace UMKM Lokal ke empat service: Catalog, Order, Payment, dan Auth. Setiap service memiliki databasenya sendiri (database per service), dan Order Service tidak membaca tabel milik service lain. Bentuk API di bawah berupa REST seperti pada lab ini; pada proyek akhir, Catalog memakai GraphQL sesuai rancangan.

| Service | Data yang dimiliki | API yang ditawarkan | Satu tempat service lain memanggilnya |
|---|---|---|---|
| Catalog / Product | produk, harga, stok, toko penjual | `GET /products`, `GET /products/:id`, `POST /products` (seller), `POST /products/:id/reserve` | Order Service memanggil `POST /products/:id/reserve` saat pembeli membuat pesanan, supaya stok hanya diubah oleh pemilik datanya |
| Order | pesanan, item pesanan beserta salinan nama dan harga saat transaksi, status (`PENDING_PAYMENT`, `PAID`) | `POST /orders`, `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id/status` | Payment Service memanggil `PATCH /orders/:id/status` untuk mengubah status menjadi `PAID` setelah webhook Midtrans diterima (di lab 10 diganti event `payment.succeeded`) |
| Payment | transaksi pembayaran, ID transaksi Midtrans, status pembayaran | `POST /payments`, `POST /payments/webhook` (dipanggil Midtrans), `GET /payments/:orderId` | Order Service memanggil `POST /payments` setelah pesanan dibuat untuk membuat tagihan |
| Auth | akun pengguna (pembeli, seller, partner), hash password, peran | `POST /auth/register`, `POST /auth/login`, `GET /auth/jwks` | Gateway memanggil `GET /auth/jwks` untuk mendapat kunci publik pemverifikasi JWT, sehingga Auth Service tidak perlu ditanya pada setiap request |

## Refleksi (Lab 09)

Karena order-service memiliki data pesanannya sendiri, riwayat pesanan tetap dapat ditampilkan saat product-service mati; yang gagal hanya pembuatan pesanan baru, itu pun dengan `503` dan pesan yang jelas, sehingga kerusakan terbatas pada satu fitur dan tidak menjatuhkan seluruh sistem seperti pada monolit. Jika stok sudah dikurangi lewat `reserve` tetapi pembuatan pesanan gagal sesudahnya, stok berkurang tanpa pesanan yang menjadi alasannya, sehingga barang tampak lebih sedikit dari yang sebenarnya dan data kedua service tidak lagi konsisten. Hal ini terjadi pada uji timeout: order-service membalas `503` setelah sekitar 2 detik, tetapi product-service tetap menyelesaikan `reserve` beberapa detik kemudian sehingga stok berkurang 3 tanpa pesanan tercatat. Perbaikannya memerlukan langkah kompensasi, misalnya endpoint untuk mengembalikan stok, atau alur asinkron dengan message queue seperti di lab 10. Harga yang dibayar dibanding monolit adalah kompleksitas: panggilan jaringan dapat lambat atau gagal sehingga perlu timeout dan penanganan error, tidak ada lagi satu transaksi yang mengubah stok dan pesanan sekaligus, dan lebih banyak proses yang harus dijalankan, diuji, dan dipantau.

## Penerapan ke Proyek (Lab 10)

Interaksi yang diubah menjadi asinkron: **konfirmasi pembayaran dari Payment Service ke Order Service**. Pada Lab 09 interaksi ini berupa panggilan `PATCH /orders/:id/status`; kini berupa event `payment.succeeded`.

| Aspek | Rancangan |
|---|---|
| Nama event | `payment.succeeded` |
| Producer | Payment Service, setelah memverifikasi signature webhook Midtrans dan menyimpan pembayaran |
| Consumer | Order Service (mengubah status pesanan dari `PENDING_PAYMENT` menjadi `PAID`); consumer lain, misalnya notifikasi, dapat ditambahkan tanpa mengubah producer |
| Exchange dan antrean | exchange `payments` (fanout, durable), antrean `order-payment-queue` (durable) |
| Properti pesan | `persistent: true`, `messageId` = `payment-{paymentId}` |

Isi pesan:

```json
{
  "type": "payment.succeeded",
  "data": { "paymentId": "pay-0021", "orderId": 2, "amount": 900000, "paidAt": "2026-11-04T10:30:00.000Z" }
}
```

Alasan interaksi ini cocok dibuat asinkron:
- Webhook Midtrans harus dijawab cepat dan dikirim ulang oleh Midtrans bila tidak dijawab, sehingga Payment Service cukup menyimpan pembayaran, menerbitkan event, lalu membalas, tanpa menunggu Order Service.
- Pembaruan status pesanan tidak harus selesai pada saat yang sama; yang penting konfirmasi pembayaran tidak hilang. Jika Order Service sedang mati, antrean menahan event sampai Order Service pulih.
- Event bisa terkirim lebih dari sekali (webhook dikirim ulang atau pengiriman ulang broker), maka Order Service harus idempotent: mengubah status menjadi `PAID` hanya jika masih `PENDING_PAYMENT` dan mencatat `messageId` yang sudah diproses di tabel databasenya.

## Refleksi (Lab 10)

Jika RabbitMQ sedang mati saat order dibuat, `publishOrderCreated` hanya mencetak peringatan dan mengembalikan `false`, sementara order tetap tersimpan dan klien tetap menerima `201`; pada uji, order #15 tersimpan tetapi event-nya tidak pernah sampai ke consumer, sehingga data order-service dan efek di service lain (email tidak terkirim) tidak konsisten dan tidak ada yang mengirim ulang. Perbaikannya antara lain menyimpan event di tabel outbox dalam transaksi yang sama dengan order lalu mengirimkannya ulang sampai broker menerima, atau menggagalkan order bila event tersebut wajib terkirim. Agar consumer idempotent secara benar, setiap event memakai `messageId` yang stabil dan unik dari producer, dan consumer mencatat `messageId` yang sudah diproses di penyimpanan yang tahan restart seperti tabel database dengan unique constraint, bukan `Set` di memori yang hilang saat proses mati seperti pada uji `--crash` ketika email terkirim dua kali. Pengecekan, efek samping, dan pencatatan itu sebaiknya satu transaksi, dan `ack` dikirim hanya sesudah transaksi berhasil, atau efeknya dibuat idempotent sendiri seperti mengatur status menjadi `PAID`. Panggilan sinkron seperti di lab 09 tetap lebih tepat ketika pemanggil membutuhkan jawabannya sekarang untuk menentukan langkah berikutnya, misalnya `reserve` stok yang hasilnya (`201`, `404`, atau `409`) menentukan balasan ke klien, dan pada permintaan membaca data.
