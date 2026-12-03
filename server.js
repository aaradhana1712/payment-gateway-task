require('dotenv').config();
const express = require('express');
const Razorpay = require('razorpay');
const crypto = require('crypto');

const app = express();
app.use(express.static('public'));

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Abhi ke liye in-memory database
const orders = {};
const processedEventIds = new Set();

function safeEqual(a, b) {
  const A = Buffer.from(a || ''), B = Buffer.from(b || '');
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

// WEBHOOK (express.json() se PEHLE hona chahiye)
app.post('/api/payment/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    return res.status(500).send('Webhook secret not configured');
  }
  if (!Buffer.isBuffer(req.body)) {
    return res.status(400).send('Invalid payload');
  }

  const signature = req.headers['x-razorpay-signature'];
  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(req.body)
    .digest('hex');

  if (!safeEqual(signature, expected)) return res.status(400).send('Invalid signature');

  const eventId = req.headers['x-razorpay-event-id'];
  if (eventId && processedEventIds.has(eventId)) {
    return res.json({ received: true, duplicate: true });
  }

  let event;
  try {
    event = JSON.parse(req.body.toString());
  } catch {
    return res.status(400).send('Invalid JSON');
  }

  if (eventId) processedEventIds.add(eventId);

  const payment = event.payload && event.payload.payment && event.payload.payment.entity;
  if (payment && payment.order_id) {
    const order = orders[payment.order_id];
    if (event.event === 'payment.captured') {
      if (order && order.status !== 'paid') {
        order.status = 'paid';
        order.paymentId = payment.id;
      }
    } else if (event.event === 'payment.failed') {
      if (order && order.status === 'created') {
        order.status = 'failed';
        order.paymentId = payment.id;
      }
    }
  }
  res.json({ received: true });
});

app.use(express.json());

// CREATE ORDER
app.post('/api/payment/create-order', async (req, res) => {
  try {
    const amount = 500; // Rs 500, amount server decide karta hai
    const order = await razorpay.orders.create({
      amount: amount * 100,
      currency: 'INR',
      receipt: 'rcpt_' + Date.now(),
    });
    orders[order.id] = { amount, status: 'created' };
    res.json({ order_id: order.id, amount: order.amount, key: process.env.RAZORPAY_KEY_ID });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Order creation failed' });
  }
});

// VERIFY SIGNATURE
app.post('/api/payment/verify', (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({ success: false, message: 'Missing payment fields' });
  }

  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(razorpay_order_id + '|' + razorpay_payment_id)
    .digest('hex');

  if (!safeEqual(razorpay_signature, expected)) {
    return res.status(400).json({ success: false, message: 'Signature mismatch' });
  }

  const order = orders[razorpay_order_id];
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  if (order.status !== 'paid') {
    order.status = 'paid';
    order.paymentId = razorpay_payment_id;
  }
  res.json({ success: true });
});

// STATUS (polling ke liye)
app.get('/api/payment/status/:orderId', (req, res) => {
  const order = orders[req.params.orderId];
  if (!order) return res.status(404).json({ error: 'Not found' });
  res.json({ status: order.status });
});

const PORT = process.env.PORT || 5000;
if (require.main === module) {
  app.listen(PORT, () => console.log('Server chal raha hai: http://localhost:' + PORT));
}

module.exports = { app, orders };