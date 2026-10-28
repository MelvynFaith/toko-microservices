require('dotenv').config({ quiet: true });
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { rateLimit } = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1); // diperlukan saat di-deploy di balik proxy (mis. Render)

// rate limit: maks. 20 request per 10 detik per alamat IP
app.use(rateLimit({
  windowMs: 10 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak request, coba lagi nanti' },
}));

// tantangan opsional lab 08: /order-service hanya bisa diakses dengan header X-API-Key yang benar
const requireApiKey = (req, res, next) => {
  if (!process.env.API_KEY || req.get('X-API-Key') !== process.env.API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

// routing: /product-service/* diteruskan ke product-service (pemilik data produk & stok)
app.use(createProxyMiddleware({
  pathFilter: '/product-service',
  target: process.env.PRODUCT_SERVICE_URL || 'http://localhost:3000',
  changeOrigin: true,
  pathRewrite: { '^/product-service': '' },
}));

// routing: /order-service/* diteruskan ke order-service (pemilik data pesanan), dilindungi API key
app.use('/order-service', requireApiKey);
app.use(createProxyMiddleware({
  pathFilter: '/order-service',
  target: process.env.ORDER_SERVICE_URL || 'http://localhost:3001',
  changeOrigin: true,
  pathRewrite: { '^/order-service': '' },
}));

app.use((req, res) => res.status(404).json({ error: 'Route tidak ditemukan' }));

const port = process.env.PORT || 8080;
app.listen(port, () => console.log(`Gateway berjalan di port ${port}`));
