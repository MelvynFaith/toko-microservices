const BASE = process.env.BASE_URL || 'http://localhost:8080';
const json = { 'Content-Type': 'application/json' };
// gateway meminta X-API-Key untuk /order-service (tantangan lab 08)
if (process.env.API_KEY) json['X-API-Key'] = process.env.API_KEY;
const QTY = 2;

(async () => {
  const list = await fetch(`${BASE}/product-service/products`).then(r => r.json());
  console.log('jumlah produk:', list.length);
  const sebelum = await fetch(`${BASE}/product-service/products/1`).then(r => r.json());
  console.log('stok produk 1 sebelumnya:', sebelum.stock);
  const o = await fetch(`${BASE}/order-service/orders`, {
    method: 'POST', headers: json, body: JSON.stringify({ productId: 1, qty: QTY }) });
  console.log('buat order:', o.status, await o.json());
  const p = await fetch(`${BASE}/product-service/products/1`).then(r => r.json());
  console.log('stok produk 1 sekarang:', p.stock);

  const lulus = list.length === 3 && o.status === 201 && p.stock === sebelum.stock - QTY;
  console.log(lulus ? 'HASIL: LULUS' : 'HASIL: GAGAL');
  process.exitCode = lulus ? 0 : 1;
})().catch(err => {
  console.error('smoke test gagal:', err.message);
  process.exit(1);
});
