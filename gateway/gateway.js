require('dotenv').config({ quiet: true });
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { rateLimit } = require('express-rate-limit');

const app = express();
app.set('trust proxy', 1); // diperlukan saat di-deploy di balik proxy (mis. Render)

// lab 12: ID permintaan dibuat di gateway lalu diteruskan proxy ke service (header x-request-id),
// dan /health dijawab sendiri. Keduanya sebelum rate limit dan proxy.
const crypto = require('crypto');
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'gateway' }));
app.use((req, res, next) => {
  const id = req.headers['x-request-id'] || crypto.randomUUID();
  req.headers['x-request-id'] = id;
  res.setHeader('X-Request-Id', id);
  const t0 = process.hrtime.bigint();
  res.on('finish', () => console.log(JSON.stringify({ time: new Date().toISOString(), service: 'gateway', id,
    method: req.method, path: req.originalUrl, status: res.statusCode,
    ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e6) })));
  next();
});

// lab 11: dokumentasi gabungan. Ditaruh sebelum rate limit dan proxy supaya /docs dan /openapi.json
// ditangani gateway sendiri, dan file statis Swagger UI tidak menghabiskan jatah rate limit.
const swaggerUi = require('swagger-ui-express');

const DOC_SOURCES = [
  { prefix: '/product-service', url: process.env.PRODUCT_DOC_URL || 'http://localhost:3000/openapi.json' },
  { prefix: '/order-service',   url: process.env.ORDER_DOC_URL   || 'http://localhost:3001/openapi.json' },
];

// respons yang dibuat gateway sendiri, jadi tidak ada di spesifikasi service
const gatewayError = (description, example) => ({
  description,
  content: { 'application/json': { schema: {
    type: 'object', properties: { error: { type: 'string', example } } } } },
});

async function buildSpec() {
  const merged = {
    openapi: '3.0.3',
    info: { title: 'Toko API (via Gateway)', version: '1.0.0' },
    servers: [{ url: '/' }],                    // "Try it out" memakai alamat gateway
    paths: {},
    components: {
      schemas: {},
      securitySchemes: { ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' } },
    },
  };
  for (const s of DOC_SOURCES) {
    try {
      const spec = await fetch(s.url, { signal: AbortSignal.timeout(2000) }).then(r => r.json());
      for (const [path, ops] of Object.entries(spec.paths || {})) {
        for (const op of Object.values(ops)) {
          op.responses[429] = gatewayError('Rate limit gateway terlampaui', 'Terlalu banyak request, coba lagi nanti');
          if (s.prefix === '/order-service') {    // requireApiKey di bawah
            op.security = [{ ApiKeyAuth: [] }];
            op.responses[401] = gatewayError('X-API-Key tidak ada atau salah', 'Unauthorized');
          }
        }
        merged.paths[s.prefix + path] = ops;
      }
      Object.assign(merged.components.schemas, (spec.components || {}).schemas);
    } catch (e) {
      console.warn('dokumentasi gagal diambil dari', s.url);
    }
  }
  return merged;
}

app.get('/openapi.json', async (req, res) => res.json(await buildSpec()));
app.use('/docs', swaggerUi.serve, swaggerUi.setup(null, { swaggerOptions: { url: '/openapi.json' } }));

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
