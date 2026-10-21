const express = require('express');

const app = express();
app.use(express.json());

const orders = [
  { id: 1, productId: 1, quantity: 2, status: 'PENDING_PAYMENT' },
  { id: 2, productId: 3, quantity: 1, status: 'PAID' },
];

app.get('/', (req, res) => res.json({ service: 'order-service', status: 'ok' }));

app.get('/orders', (req, res) => res.json(orders));

app.get('/orders/:id', (req, res) => {
  const order = orders.find((o) => o.id === Number(req.params.id));
  if (!order) return res.status(404).json({ error: 'Order tidak ditemukan' });
  res.json(order);
});

app.post('/orders', (req, res) => {
  const { productId, quantity } = req.body;
  if (!productId || !quantity) return res.status(400).json({ error: 'productId dan quantity wajib diisi' });
  const order = { id: orders.length + 1, productId, quantity, status: 'PENDING_PAYMENT' };
  orders.push(order);
  res.status(201).json(order);
});

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`order-service berjalan di port ${port}`));
