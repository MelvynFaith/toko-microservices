# Toko Microservices - Lab 09 sampai Lab 13

**Nama:** Efraim Melvyn Rafelino Lahai
**NIM:** 5803024009
**Proyek:** Marketplace UMKM Lokal
**Jenis tugas:** Individu

**Lab 09:** aplikasi toko monolit kecil (produk + pesanan) dipecah menjadi dua service dengan data masing-masing, dihubungkan lewat HTTP dengan timeout dan penanganan error, lalu dipasang di belakang API gateway dari Lab 08. Pemetaan ke proyek ada di [Penerapan ke Proyek (Lab 09)](#penerapan-ke-proyek-lab-09).

**Lab 10:** order-service menerbitkan event `order.created` ke RabbitMQ dan notification-service mengonsumsinya, sehingga komunikasi yang tidak harus selesai saat itu juga berjalan asinkron. Lihat [Lab 10 - Komunikasi via Message Queue](#lab-10---komunikasi-antar-service-via-message-queue). Kondisi akhir Lab 09 ditandai dengan tag `lab-09`.

**Lab 11:** product-service dan order-service menghasilkan spesifikasi OpenAPI dari anotasi `@openapi` di kodenya (code-first), dan gateway menggabungkan keduanya menjadi satu Swagger UI di **http://localhost:8080/docs**. Lihat [Lab 11 - Dokumentasi API Otomatis](#lab-11---dokumentasi-api-otomatis-openapiswagger).

**Lab 12:** pengujian otomatis (`npm test`), `/health` dan `/metrics` serta log JSON dengan `X-Request-Id` yang terlacak lintas gateway dan kedua service, skrip `monitor.js`, dan workflow GitHub Actions. Lihat [Lab 12 - Automated Testing & Monitoring](#lab-12---automated-testing--monitoring-api).

**Lab 13:** setiap service dikemas dalam container dan seluruh sistem (gateway, dua service, RabbitMQ, consumer) dijalankan dengan satu perintah, `docker compose up --build`. Lihat [Menjalankan dengan Docker Compose](#menjalankan-dengan-docker-compose-lab-13).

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
├── openapi.json             # spesifikasi gabungan dari gateway :8080/openapi.json (Lab 11)
├── package.json             # skrip npm test dan npm run monitor (Lab 12)
├── tests/api.test.js        # test otomatis lewat gateway (Lab 12)
├── monitor.js               # pemantau /health tiap 5 detik (Lab 12)
├── .github/workflows/ci.yml # CI: build stack Compose lalu npm test (Lab 12, dipakai ulang di Lab 13)
├── docker-compose.yml       # seluruh sistem dalam satu file (Lab 13)
├── .env.example             # contoh .env untuk Compose: API_KEY (Lab 13)
├── */Dockerfile, */.dockerignore   # image tiap service (Lab 13)
├── postman/                 # koleksi Postman
└── docs/
    ├── arsitektur-lab10.png # diagram arsitektur (sumber: arsitektur-lab10.svg)
    └── proyek-payment-service.openapi.yaml   # dokumentasi Payment Service proyek (Lab 11)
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

Alamat broker dibaca dari variabel lingkungan `AMQP_URL` (bawaan `amqp://localhost`); tidak ada kredensial broker di repository. RabbitMQ dan notification-service tidak wajib untuk Lab 11; tanpa RabbitMQ, order-service hanya mencetak peringatan di log dan pesanan tetap dibuat.

Alamat dokumentasi (Lab 11):

| Alamat | Isi |
|---|---|
| http://localhost:8080/docs | Swagger UI gabungan lewat gateway (dipakai untuk Try it out) |
| http://localhost:8080/openapi.json | Spesifikasi gabungan, dibuat ulang setiap diminta |
| http://localhost:3000/docs, http://localhost:3000/openapi.json | Dokumentasi product-service saja |
| http://localhost:3001/docs, http://localhost:3001/openapi.json | Dokumentasi order-service saja |

Endpoint `/order-service/*` di gateway wajib header `X-API-Key`. Di `:8080/docs`, klik **Authorize** dan isi nilai `API_KEY` dari `gateway/.env` sebelum memakai Try it out.

### Variabel environment

| Variabel | Dipakai oleh | Bawaan | Fungsi |
|---|---|---|---|
| `PORT` | semua service HTTP | `3000` / `3001` / `8080` | Port service |
| `PRODUCT_SERVICE_URL` | gateway, order-service | `http://localhost:3000` | Alamat product-service |
| `ORDER_SERVICE_URL` | gateway | `http://localhost:3001` | Alamat order-service |
| `API_KEY` | gateway (dan `smoke-test.js`) | tidak ada | Nilai header `X-API-Key` untuk `/order-service/*`; tanpa nilai ini semua request ke order-service ditolak `401` |
| `PRODUCT_DOC_URL` | gateway | `http://localhost:3000/openapi.json` | Sumber spesifikasi product-service untuk dokumentasi gabungan |
| `ORDER_DOC_URL` | gateway | `http://localhost:3001/openapi.json` | Sumber spesifikasi order-service untuk dokumentasi gabungan |
| `AMQP_URL` | order-service, notification-service | `amqp://localhost` | Alamat RabbitMQ (Lab 10) |
| `BASE_URL` | `smoke-test.js`, `tests/api.test.js` | `http://localhost:8080` | Alamat gateway yang diuji |
| `GATEWAY_URL`, `PRODUCT_URL`, `ORDER_URL` | `monitor.js` | `http://localhost:8080` / `:3000` / `:3001` | Alamat yang dipantau lewat `/health` |
| `INTERVAL_MS` | `monitor.js` | `5000` | Selang pengecekan dalam milidetik |

Gateway membaca variabelnya dari `gateway/.env` (contoh di `gateway/.env.example`); service lain membaca dari environment shell. `tests/api.test.js` membaca `API_KEY` dari environment shell, bukan dari `gateway/.env`: di PowerShell jalankan `$env:API_KEY="<isi key>"; npm test`. Tanpa `API_KEY`, test yang memanggil `/order-service` gagal dengan `401`.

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

## Lab 11 - Dokumentasi API Otomatis (OpenAPI/Swagger)

Pendekatan code-first: anotasi `@openapi` (YAML di dalam komentar) ditulis di file yang sama dengan route-nya, lalu `swagger-jsdoc` membacanya (`apis: [__filename]`) dan `swagger-ui-express` menyajikannya. Setiap service menyajikan `/openapi.json` dan `/docs` miliknya sendiri. Gateway tidak menyimpan salinan; setiap kali `/openapi.json` diminta, gateway mengambil spesifikasi kedua service, menambahkan prefix `/product-service` dan `/order-service` pada path, menggabungkan `components.schemas`, dan memakai `servers: [{ url: '/' }]` supaya Try it out memanggil gateway.

Rute `/docs` dan `/openapi.json` di gateway dipasang sebelum rate limit dan proxy. Jika salah satu service mati, gateway mencetak `dokumentasi gagal diambil dari <url>` dan dokumentasi gabungan hanya berisi service yang menyala.

Tambahan dari gateway pada spesifikasi gabungan. Respons berikut dibuat gateway sendiri, jadi tidak mungkin ada di spesifikasi service:
- `securitySchemes.ApiKeyAuth` (header `X-API-Key`) dan `security` pada semua path `/order-service/*`, sehingga Swagger UI menampilkan tombol **Authorize** dan mengirim header itu saat Try it out.
- Respons `401` pada path `/order-service/*` (API key tidak ada atau salah) dan `429` pada semua path (rate limit 20 request per 10 detik).

[openapi.json](openapi.json) adalah hasil `GET http://localhost:8080/openapi.json` saat kedua service menyala: 4 path, 5 skema. Divalidasi dengan `@apidevtools/swagger-parser` tanpa error; untuk tugas juga ditempel di editor.swagger.io.

### Uji dari dokumentasi (langkah 04)

Dijalankan lewat `:8080/docs` (Try it out, setelah Authorize) dan dicek ulang dengan curl ke gateway:

| Request | Status | Body | Terdokumentasi |
|---|---|---|---|
| `POST /order-service/orders` `{"productId":1,"qty":2}` | `201` | `{"id":1,"productId":1,"productName":"Keyboard Mekanik","qty":2,"total":900000,...}` | ya |
| `GET /product-service/products/1` sesudahnya | `200` | `"stock":8` (semula 10) | ya |
| `POST /order-service/orders` `{"productId":1,"qty":999}` | `409` | `{"error":"Stok tidak cukup"}` | ya |
| `POST /order-service/orders` `{"productId":99,"qty":1}` | `404` | `{"error":"Produk tidak ditemukan"}` | ya |
| `POST /order-service/orders` `{"productId":1,"qty":0}` | `400` | `{"error":"productId dan qty harus bilangan bulat > 0"}` | ya |
| `POST /order-service/orders`, product-service dimatikan | `503` | `{"error":"product-service tidak tersedia, coba lagi nanti"}` | ya |
| `GET /order-service/orders` tanpa `X-API-Key` | `401` | `{"error":"Unauthorized"}` | ya, ditambahkan gateway |
| `GET /product-service/products` ke-21 dalam 10 detik | `429` | `{"error":"Terlalu banyak request, coba lagi nanti"}` | ya, ditambahkan gateway |

Celah dokumentasi yang ditemukan:
- **`401` dan `429` tidak ada di spesifikasi service.** Kedua status dibuat gateway, bukan service. Sebelum ditambahkan di `buildSpec`, status ini muncul saat Try it out tetapi tidak ada di daftar respons. Sekarang sudah didokumentasikan.
- **`504` saat service tujuan mati.** `GET /product-service/products` ketika product-service mati dijawab proxy gateway dengan `504` dan body teks biasa `Error occurred while trying to proxy: localhost:8080/products`, bukan JSON. Status ini belum didokumentasikan; perbaikannya adalah handler error proxy yang membalas JSON, lalu `504` ditambahkan di gateway seperti `429`.
- **Nama skema `Error` bentrok.** Kedua service memakai nama `Error`, dan penggabungan dengan `Object.assign` menyimpan milik order-service. Akibatnya contoh respons `404` di `GET /product-service/products/{id}` pada `:8080/docs` tertulis `Stok tidak cukup`. Bentuknya sama, hanya contohnya keliru. Perbaikannya adalah nama skema yang unik per service (mis. `ProductError`, `OrderError`) atau gateway memberi prefix nama skema saat menggabungkan.

### Drift (langkah 05)

1. Field `category: 'Periferal'` ditambahkan pada ketiga produk di array `products` tanpa mengubah anotasi.
2. `GET /product-service/products` lewat Try it out mengembalikan `category`, tetapi skema `Product` dan contoh respons di `/docs` tidak memuatnya. Dokumentasi menjanjikan bentuk data yang sudah tidak benar.
3. Perbaikan: `category: { type: string, example: Periferal }` ditambahkan pada skema `Product` di anotasi product-service. Setelah restart dan muat ulang `/docs`, skema dan contoh memuat `category`, dan gateway ikut benar tanpa diubah karena mengambil spesifikasi saat diminta.

Kode sekarang berada pada kondisi sesudah diperbaiki. Untuk mengulang kondisi sebelum diperbaiki (screenshot), hapus sementara baris `category` di anotasi skema `Product`, lalu restart product-service.

Code-first mengurangi drift karena anotasi berada di file yang sama dengan route, ikut ter-commit dan ter-review bersama kodenya, dan gateway selalu membaca versi terbaru. Risikonya tidak hilang karena anotasi tetap teks yang ditulis tangan: `swagger-jsdoc` tidak memeriksa apakah objek yang benar-benar dikirim `res.json()` sama dengan skemanya, jadi kode dapat berubah tanpa anotasi ikut berubah, seperti pada langkah ini.

### Impor ke Postman (langkah 06)

Postman: **Import**, pilih [openapi.json](openapi.json). Koleksi dibuat berisi seluruh endpoint tanpa membuat request satu per satu. Untuk request `/order-service/*`, isi API key pada tab Authorization (koleksi mengimpor skema `ApiKeyAuth`) dengan nilai `API_KEY` dari `gateway/.env`, dan isi variabel `baseUrl` dengan `http://localhost:8080` karena `servers` di spesifikasi gabungan bernilai `/`.

## Penerapan ke Proyek (Lab 11)

Service yang menjadi tanggung jawab saya di proyek Marketplace UMKM Lokal adalah **Payment Service**. Dokumentasinya ada di [docs/proyek-payment-service.openapi.yaml](docs/proyek-payment-service.openapi.yaml) (lolos validasi OpenAPI 3.0.3), berisi tiga endpoint lengkap dengan skema permintaan, skema respons, dan kode error:

| Method | Path | Dipanggil oleh | Respons |
|---|---|---|---|
| POST | `/payments` | Order Service, setelah pesanan dibuat | `201`, `400`, `401`, `409` (pesanan sudah punya pembayaran aktif), `502` (Midtrans gagal) |
| POST | `/payments/webhook` | Midtrans | `200` (termasuk notifikasi ulangan), `400`, `403` (`signature_key` tidak cocok), `404` |
| GET | `/payments/{orderId}` | pembeli dan Order Service | `200`, `401`, `404` |

Skema yang dipakai: `PaymentRequest`, `Payment` (status `PENDING`, `PAID`, `FAILED`, `EXPIRED`), `MidtransNotification`, dan `Error`. Di proyek, isi file ini dipindahkan menjadi anotasi `@openapi` di kode Payment Service dengan pola yang sama seperti lab ini.

## Refleksi (Lab 11)

Dibanding contract-first di lab 03, code-first lebih cepat untuk service yang sudah berjalan dan dokumentasinya berada di samping kode sehingga lebih jarang tertinggal, tetapi kontrak baru ada setelah kode ditulis sehingga anggota lain tidak bisa mulai lebih dulu dengan mock, dan rancangan API cenderung mengikuti implementasi, bukan kebutuhan pemakainya. Drift tetap bisa terjadi karena anotasi tidak dicek terhadap respons nyata, seperti field `category` yang muncul di respons tetapi tidak di skema. Dalam tim, drift dicegah dengan menjadikan perubahan anotasi bagian wajib dari setiap pull request yang mengubah route atau bentuk data, dan dengan uji kontrak otomatis di CI, misalnya koleksi hasil impor `openapi.json` yang memvalidasi setiap respons terhadap skemanya, sehingga build gagal ketika kode dan dokumentasi tidak sama. Event `order.created` dari lab 10 tidak muncul di OpenAPI karena OpenAPI hanya menjelaskan request dan response HTTP; event didokumentasikan dengan AsyncAPI, yang menjelaskan channel (exchange `orders`, tipe fanout), operasi publish oleh order-service dan subscribe oleh notification-service, serta skema pesan `{ type, data }` dan header `messageId`. Skema `Order` dapat dipakai bersama oleh dokumen OpenAPI dan AsyncAPI supaya isi `data` pada event tidak berbeda dari respons `POST /orders`.

## Lab 12 - Automated Testing & Monitoring API

### Menjalankan test

Nyalakan product-service, order-service, dan gateway seperti di bagian Cara Menjalankan (RabbitMQ dan notification-service tidak perlu), lalu dari akar repository:

```powershell
$env:API_KEY="<isi dengan API_KEY gateway>"
npm test
```

`tests/api.test.js` memakai test runner bawaan Node.js dan berjalan terhadap gateway `:8080` seperti klien sungguhan. Ada 10 test: bentuk daftar produk (`200`), satu produk (`200`), id tak dikenal (`404`), order berhasil (`201`) disertai pemeriksaan stok berkurang 1, qty melebihi stok (`409`), input tidak valid (`400`), produk tak dikenal pada order (`404`), pesanan baru muncul di daftar, `GET /product-service/health` (`200`, `status: ok`), dan header `X-Request-Id` pada respons order. Perbandingan stok bersifat relatif, jadi hasil tetap lulus saat dijalankan berulang.

Gateway membatasi 20 request per 10 detik per IP. Satu kali `npm test` memakai sekitar 13 request, jadi tunggu sekitar 10 detik antara dua run; run kedua langsung sesudah yang pertama dapat terkena `429`.

```text
$ npm test
✔ GET /products mengembalikan daftar produk yang bentuknya benar
✔ GET /products/:id mengembalikan satu produk
✔ GET /products/:id untuk id tak dikenal mengembalikan 404
✔ POST /orders berhasil (201) dan mengurangi stok produk
✔ POST /orders dengan qty melebihi stok mengembalikan 409
✔ POST /orders dengan input tidak valid mengembalikan 400
✔ POST /orders untuk produk tak dikenal mengembalikan 404
✔ GET /orders memuat pesanan yang baru dibuat
✔ GET /product-service/health mengembalikan 200 dan status ok
✔ POST /orders memuat header X-Request-Id pada respons
ℹ tests 10   ℹ pass 10   ℹ fail 0
```

![npm test: 10 test lulus](docs/bukti-lab12-1-npm-test-lulus.png)

### Test menangkap regresi (langkah 03)

Di endpoint `reserve` pada `product-service.js`, status untuk "Stok tidak cukup" diubah sementara dari `409` menjadi `400`, product-service di-restart, lalu `npm test` dijalankan:

```text
✖ POST /orders dengan qty melebihi stok mengembalikan 409
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  400 !== 409
    actual: 400,
    expected: 409,
ℹ pass 9   ℹ fail 1
```

Pesan itu langsung menunjuk test, nilai yang diharapkan (`409`), dan nilai aktual (`400`). Ini perubahan yang sama dengan yang dijanjikan dokumentasi Lab 11 (`409` untuk stok tidak cukup), jadi test menjaga janji dokumentasi tetap benar. Setelah dikembalikan ke `409` dan service di-restart, hasilnya kembali `pass 10`.

![Test 409 gagal: 400 !== 409](docs/bukti-lab12-2-test-gagal-409.png)

![Semua test lulus lagi setelah dikembalikan ke 409](docs/bukti-lab12-3-test-lulus-setelah-perbaikan.png)

### Health, metrik, dan log terstruktur (langkah 04 dan 05)

`product-service/observability.js` dan `order-service/observability.js` berisi kode yang sama (disalin supaya tiap service tetap mandiri saat di-deploy). Keduanya menambahkan:

| Endpoint | Isi |
|---|---|
| `GET /health` | `{"status":"ok","service":"product-service","uptimeSec":26}`; tidak dicatat di log supaya polling tidak meramaikan log |
| `GET /metrics` | `{"service":"order-service","startedAt":"...","requests":25,"errors5xx":2,"avgMs":20}` |

Gateway menjawab `GET /health` sendiri (`{"status":"ok","service":"gateway"}`). Ketiganya dipasang sebelum rate limit dan proxy. `/health` dan `/metrics` service juga dapat dicapai lewat gateway, misalnya `/product-service/health`.

Setiap permintaan menghasilkan satu baris log JSON di tiap proses yang dilaluinya. Gateway membuat `X-Request-Id` bila klien belum mengirimnya, meneruskannya ke service lewat proxy, dan order-service meneruskannya lagi pada panggilan `reserve` ke product-service. Satu `POST /order-service/orders` terlacak dengan id yang sama di tiga log:

```text
gateway:         {"service":"gateway","id":"c5e6dd03-8892-484b-aa0b-67c2a5400f3d","method":"POST","path":"/order-service/orders","status":201,"ms":27}
order-service:   {"service":"order-service","id":"c5e6dd03-8892-484b-aa0b-67c2a5400f3d","method":"POST","path":"/orders","status":201,"ms":16}
product-service: {"service":"product-service","id":"c5e6dd03-8892-484b-aa0b-67c2a5400f3d","method":"POST","path":"/products/1/reserve","status":200,"ms":2}
```

![Log gateway, order-service, dan product-service dengan id permintaan yang sama](docs/bukti-lab12-4-log-id-sama.png)

(Field `time` dihilangkan di blok teks di atas agar baris lebih pendek; screenshot memuatnya. Pada screenshot, id `60cce640-5c9d-4c69-84cf-ad5980e6a1fc` terpotong ke baris berikutnya karena lebar terminal.) Perhatikan bahwa gateway mencatat `ms: 27` sedangkan order-service `16` dan product-service `2`: selisihnya adalah waktu yang dipakai di lapisan di atasnya, sehingga id juga membantu melihat di mana waktu habis.

### Monitor (langkah 06)

`node monitor.js` memanggil `/health` gateway, product-service, dan order-service tiap 5 detik (`INTERVAL_MS` mengubahnya), mencatat UP/DOWN dengan latensi, dan mencetak `ALERT` saat status berubah dari UP ke DOWN dan `RECOVERED` saat kembali. Contoh run dengan `INTERVAL_MS=1000`; product-service dimatikan lalu dinyalakan kembali:

```text
11:59:58 gateway=UP(17ms)  product-service=UP(17ms)  order-service=UP(17ms)
11:59:59 gateway=UP(10ms)  product-service=DOWN(9ms)  order-service=UP(5ms)
ALERT: product-service DOWN
12:00:00 gateway=UP(7ms)  product-service=DOWN(9ms)  order-service=UP(7ms)
12:00:03 gateway=UP(3ms)  product-service=UP(8ms)  order-service=UP(2ms)
RECOVERED: product-service
```

![Monitor: ALERT saat product-service mati, RECOVERED saat menyala](docs/bukti-lab12-5-monitor-alert-recovered.png)

Dua order dikirim saat product-service mati; keduanya dibalas `503`. Sesudahnya `GET :3001/metrics` menunjukkan `"errors5xx":2`, sesuai kegagalan tadi.

Catatan: `/health` hanya menjawab "proses ini hidup"; ia tidak memeriksa product-service dari order-service. Saat product-service mati, `order-service=UP` tetap tampil walau pembuatan pesanan gagal. Lihat refleksi (c).

### CI (langkah 08)

`.github/workflows/ci.yml` dijalankan pada setiap push dan pull request: `npm ci` di tiga folder service, menyalakan product-service, order-service, dan gateway di latar belakang, menunggu ketiga `/health` menjawab (maksimal 30 detik masing-masing), menjalankan `npm test`, dan selalu mencetak log ketiga service (`if: always()`) agar penyebab kegagalan terlihat. `API_KEY` untuk gateway dan test diisi di level job dengan nilai `ci-test-key`; nilai ini hanya ada di mesin CI dan bukan rahasia, karena `gateway/.env` tidak ikut di-commit. Peringatan koneksi RabbitMQ di log order-service pada CI normal karena RabbitMQ tidak dijalankan.

## Penerapan ke Proyek (Lab 12)

Service tanggung jawab saya di proyek adalah Payment Service. Rancangan pengujiannya, mengikuti pola lab ini:

| Test | Jenis | Yang diperiksa |
|---|---|---|
| `POST /payments` dengan `orderId` dan `amount` valid | jalur sukses | `201`, `status: PENDING`, `amount` sama dengan permintaan |
| `POST /payments/webhook` dengan `signature_key` salah | jalur error | `403` dan status pembayaran tetap `PENDING` |
| `POST /payments/webhook` valid (`settlement`) | efek samping | `GET /payments/{orderId}` berubah menjadi `PAID` dan event `payment.succeeded` diterbitkan satu kali, juga saat notifikasi yang sama dikirim dua kali |

Payment Service juga memerlukan `/health` yang memeriksa koneksi database miliknya, dan `TARGETS` di `monitor.js` ditambah satu entri untuk Payment Service. Workflow `ci.yml` perlu menyalakan Payment Service dan database ujinya sebelum `npm test`.

## Refleksi (Lab 12)

Test saya tidak akan menangkap hal yang tidak pernah diperiksanya: field yang tidak diperiksa bentuknya (misalnya `category` pada Lab 11 muncul tanpa ada test yang gagal), kinerja dan perilaku di bawah beban, kegagalan di luar yang saya bayangkan seperti konsistensi stok saat timeout (stok berkurang 3 tanpa pesanan pada uji Lab 09), dan event `order.created` karena test hanya melihat respons HTTP. ID permintaan penting pada microservices karena satu transaksi pengguna menghasilkan baris log di banyak proses; tanpa id yang sama, tidak ada cara memastikan baris di order-service dan product-service berasal dari pesanan yang sama, terutama ketika banyak permintaan berjalan bersamaan. Log yang hanya tampil di terminal hilang saat terminal ditutup atau proses restart, terpisah per mesin, tidak dapat dicari lintas service, dan tidak dapat memberi peringatan; karena itu log perlu dikirim ke penyimpanan terpusat (sesuai prinsip log sebagai aliran peristiwa di The Twelve-Factor App). Jika `/health` selalu menjawab "ok" tanpa memeriksa dependensi, monitor dan penyeimbang beban menganggap service sehat padahal tidak dapat bekerja, dan itu persis terlihat di lab ini: saat product-service mati, order-service tetap `UP` padahal setiap order dibalas `503`; sebaliknya pemeriksaan dependensi yang terlalu ketat dapat membuat satu service yang mati menandai semua service lain tidak sehat. Satu hal yang lulus di laptop tetapi gagal di CI adalah `401` pada semua test order: di laptop `API_KEY` dibaca dari `gateway/.env`, sedangkan file itu ada di `.gitignore` sehingga tidak ikut ke mesin CI, dan gateway menolak semua request ke `/order-service` kecuali `API_KEY` diatur lewat `env` pada workflow. Contoh lain adalah nama file dengan huruf besar-kecil berbeda yang diterima Windows tetapi tidak oleh Linux di GitHub Actions.

## Menjalankan dengan Docker Compose (Lab 13)

Prasyarat: Docker Desktop yang sedang berjalan (Compose v2). Hentikan service yang dijalankan manual di terminal dan container `rabbit` dari Lab 10 (`docker rm -f rabbit`) agar port 8080 dan 15672 tidak bentrok.

```powershell
copy .env.example .env          # lalu isi API_KEY di .env (file ini tidak masuk git)
docker compose up --build       # atau: docker compose up -d --build --wait
```

Compose membaca `API_KEY` dari file `.env` di akar repository atau dari environment shell, dan menolak start bila kosong. Nilai ini diteruskan ke gateway.

| Alamat | Isi |
|---|---|
| http://localhost:8080 | Gateway, satu-satunya pintu masuk ke product-service dan order-service |
| http://localhost:8080/docs | Dokumentasi gabungan Lab 11 |
| http://localhost:15672 | Dashboard RabbitMQ (`guest` / `guest`) |

Port 3000 dan 3001 tidak dibuka ke host; service hanya terjangkau di jaringan Compose.

Menjalankan test (PowerShell, dari akar repository; test yang sama dengan Lab 12, tanpa diubah):

```powershell
$env:API_KEY="<sama dengan API_KEY di .env>"
npm test
```

Perintah lain: `docker compose ps` (status dan health), `docker compose logs order-service product-service notification-service`, `docker compose down` (mematikan; tambahkan `-v` untuk menghapus volume, saat ini tidak ada).

### Isi konfigurasi

- Satu `Dockerfile` per service (`node:22-alpine`, `npm ci --omit=dev` sebelum `COPY . .` agar lapisan dependensi di-cache, `USER node`). Notification-service tanpa `EXPOSE` karena hanya consumer. `.dockerignore` mengecualikan `node_modules`, `.git`, `npm-debug.log`, dan `.env`.
- Alamat antar service memakai nama service di jaringan Compose: `PRODUCT_SERVICE_URL=http://product-service:3000`, `ORDER_SERVICE_URL=http://order-service:3001`, `AMQP_URL=amqp://rabbitmq`. Gateway, order-service, dan notification-service sudah membacanya dari environment sejak lab sebelumnya, dan nilai bawaan `localhost` dipertahankan sehingga semuanya tetap dapat dijalankan manual.
- `depends_on` dengan `condition: service_healthy` mengatur urutan start berdasarkan `/health` (RabbitMQ memakai `rabbitmq-diagnostics ping`): product-service dan RabbitMQ, lalu order-service dan notification-service, lalu gateway.
- Hanya gateway (`8080`) dan dashboard RabbitMQ (`15672`) yang punya `ports`.

### Hasil pengujian

`docker compose up -d --build --wait` menghasilkan semua service sehat (notification-service tidak punya healthcheck, hanya `Up`):

```text
gateway                Up (healthy)    0.0.0.0:8080->8080/tcp
notification-service   Up
order-service          Up (healthy)    3001/tcp
product-service        Up (healthy)    3000/tcp
rabbitmq               Up (healthy)    0.0.0.0:15672->15672/tcp
```

- `npm test` terhadap stack: `pass 10`, `fail 0`, tanpa mengubah test.
- Satu `POST /order-service/orders` terlacak dengan id yang sama di log gateway, order-service, dan product-service (`docker compose logs`), disusul baris `[notification-queue] email terkirim: pesanan #...` dari notification-service.
- `curl localhost:3000/health` dari host ditolak (port tidak dibuka).

Latihan kegagalan:

```text
docker compose stop product-service
POST /order-service/orders  -> 503 {"error":"product-service tidak tersedia, coba lagi nanti"}
docker compose ps           -> gateway dan order-service tetap "healthy"; product-service tidak tampil (sudah berhenti)

docker compose start product-service   (tunggu "healthy")
POST /order-service/orders  -> 201 {"id":4,"productId":1,...}
```

Gateway dan order-service tetap `healthy` walau product-service mati, karena `/health` mereka hanya memeriksa prosesnya sendiri (lihat refleksi Lab 12 bagian c).

Perubahan kode tidak langsung terlihat: teks pesan error order-service diubah sementara; `docker compose up -d` tanpa `--build` tetap menjawab teks lama, sedangkan `docker compose up -d --build order-service` menjawab teks baru. Container berisi salinan kode saat build, bukan folder lokal. Perubahan itu sudah dikembalikan.

Data hilang saat container dibuat ulang: setelah satu order (`orders=1`, stok produk 1 = 8), `docker compose down` lalu `docker compose up -d` mengembalikan `orders=0` dan stok `10`.

### CI

`.github/workflows/ci.yml` kini menjalankan `docker compose up -d --build --wait`, `npm test`, mencetak `docker compose logs`, lalu `docker compose down -v`. `API_KEY: ci-test-key` diisi di level job (nilai CI saja, bukan rahasia) dan dibaca Compose untuk gateway serta oleh test.

## Penerapan ke Proyek (Lab 13)

Rancangan untuk Payment Service di proyek Marketplace UMKM Lokal: `payment-service/Dockerfile` dengan pola yang sama (port aplikasinya diganti) dan satu entri di `docker-compose.yml` sistem proyek: `build: ./payment-service`, `healthcheck` ke `/health`, `depends_on` ke database dan RabbitMQ dengan `service_healthy`, alamat database dan broker lewat environment, dan tanpa `ports` karena hanya gateway yang dibuka ke host. Kunci Midtrans dan kredensial database diberikan lewat `.env` yang tidak masuk git, bukan ditulis di compose.

## Refleksi (Lab 13)

Order-service memanggil `http://product-service:3000` karena di dalam container `localhost` berarti container itu sendiri, tempat tidak ada product-service; nama `product-service` diterjemahkan ke alamat IP container oleh server DNS bawaan Docker pada jaringan Compose, yang mendaftarkan setiap service dengan namanya, sehingga alamat tetap benar walau IP berubah saat container dibuat ulang. Container bersifat sementara: data di memori, dan juga di filesystem container, hilang saat container dibuat ulang, seperti terlihat saat `docker compose down` mengembalikan `orders=0` dan stok `10`. Sistem nyata membutuhkan penyimpanan di luar container, yaitu database terkelola seperti Neon atau minimal volume yang dipasang ke container, sehingga data bertahan melewati deploy ulang dan crash. Kredensial bawaan seperti `guest/guest` RabbitMQ di `docker-compose.yml` yang masuk repository dapat dibaca siapa pun yang punya akses repository dan sering terbawa ke lingkungan lain, serta tetap ada di riwayat git walau kemudian dihapus; di lab ini aman karena broker tidak dibuka ke host dan hanya dipakai lokal, tetapi di produksi rahasia diberikan lewat environment variable atau secret manager milik platform (bukan di file yang di-commit), diganti dengan kredensial unik per lingkungan, dan dapat dirotasi tanpa mengubah kode.
