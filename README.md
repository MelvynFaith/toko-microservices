# Lab 08 - API Gateway Sederhana

**Nama:** Efraim Melvyn Rafelino Lahai
**NIM:** 5803024009
**Kelompok:** D (Marketplace UMKM Lokal)
**Jenis tugas:** Individu

API Gateway Node.js + Express yang mem-proxy request ke dua service berdasarkan path, dengan rate limiting dan pengecekan API key.

## Arsitektur

![Diagram arsitektur](docs/arsitektur.png)

Klien hanya mengenal satu alamat, yaitu gateway di port `8080`.

| Path di gateway | Diteruskan ke | Keterangan |
|---|---|---|
| `/service-a/*` | product-service `http://localhost:3000` | Katalog produk UMKM |
| `/service-b/*` | order-service `http://localhost:3001` | Order; wajib header `X-API-Key` |
| path lain | - | `404` JSON |

Prefix dihapus dengan `pathRewrite`, jadi `/service-a/products` sampai di service sebagai `/products`.

## Struktur Folder

```text
.
├── gateway/
│   ├── gateway.js           # routing, rate limit, API key
│   ├── test-rate-limit.js   # 30 request beruntun untuk membuktikan 429
│   ├── .env.example
│   └── package.json
├── service-a/               # product-service, port 3000
├── service-b/               # order-service, port 3001
├── postman/                 # koleksi Postman
└── docs/arsitektur.png      # diagram arsitektur (sumber: arsitektur.svg)
```

## Cara Menjalankan

Butuh Node.js 18+ (untuk `fetch` bawaan di skrip uji).

```bash
# instal dependensi
cd service-a && npm install && cd ..
cd service-b && npm install && cd ..
cd gateway && npm install && cd ..

# konfigurasi gateway: salin lalu isi API_KEY
cp gateway/.env.example gateway/.env
```

Jalankan tiga proses di tiga terminal terpisah:

```bash
cd service-a && node index.js    # port 3000
cd service-b && node index.js    # port 3001
cd gateway && node gateway.js    # port 8080
```

## Endpoint

| Method | Lewat gateway | Header |
|---|---|---|
| GET | `/service-a/products` | - |
| GET | `/service-a/products/:id` | - |
| POST | `/service-a/products` | `Content-Type: application/json` |
| GET | `/service-b/orders` | `X-API-Key` |
| GET | `/service-b/orders/:id` | `X-API-Key` |
| POST | `/service-b/orders` | `X-API-Key`, `Content-Type: application/json` |

Koleksi Postman ada di [postman/lab08-api-gateway.postman_collection.json](postman/lab08-api-gateway.postman_collection.json). Setelah import, isi variabel koleksi `apiKey` sama dengan `API_KEY` di `gateway/.env`.

## Pengujian

### Routing lewat satu port

```text
GET  /service-a/products                  -> 200 (daftar produk)
GET  /service-b/orders  tanpa X-API-Key   -> 401 {"error":"Unauthorized"}
GET  /service-b/orders  dengan X-API-Key  -> 200 (daftar order)
POST /service-b/orders  dengan X-API-Key  -> 201 (order baru)
GET  /unknown                             -> 404 {"error":"Route tidak ditemukan"}
```

### Rate limiting

Batas 20 request per 10 detik per IP. Dengan gateway dan service-a berjalan:

```bash
cd gateway && node test-rate-limit.js
```

Hasil: request 1 sampai 20 mendapat `200`, request 21 sampai 30 mendapat `429`.

## Refleksi

Karena klien hanya mengenal satu alamat gateway, lokasi, port, dan jumlah service di belakangnya dapat berubah tanpa klien ikut diubah; cukup konfigurasi `SERVICE_A_URL` dan `SERVICE_B_URL` di gateway yang disesuaikan. Gateway juga menjadi satu titik untuk menerapkan kebijakan yang sama bagi semua service, seperti rate limiting dan pengecekan API key, sehingga logika itu tidak perlu ditulis ulang di setiap service. Risikonya, gateway menjadi single point of failure: jika gateway mati, seluruh service tidak dapat diakses klien walaupun product-service dan order-service sebenarnya masih berjalan normal. Karena itu, di sistem nyata gateway perlu dijalankan lebih dari satu instance di belakang load balancer dan dipantau dengan health check.
