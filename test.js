const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_dummy_key';
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'dummy_key_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || 'dummy_webhook_secret';

const { app, orders } = require('./server');

function signVerify(orderId, paymentId) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signWebhook(rawBody) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');
}

async function runTests() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Seed a created order and verify invalid signature is rejected
    orders['order_test_1'] = { amount: 500, status: 'created' };
    let res = await fetch(`${base}/api/payment/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: 'invalid_signature',
      }),
    });
    assert.equal(res.status, 400);
    assert.equal(orders['order_test_1'].status, 'created');

    // 2. Verify valid HMAC signature marks order as paid
    res = await fetch(`${base}/api/payment/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        razorpay_order_id: 'order_test_1',
        razorpay_payment_id: 'pay_test_1',
        razorpay_signature: signVerify('order_test_1', 'pay_test_1'),
      }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { success: true });
    assert.equal(orders['order_test_1'].status, 'paid');

    // 3. Status polling endpoint returns paid
    res = await fetch(`${base}/api/payment/status/order_test_1`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'paid' });

    // 4. Webhook rejects invalid signature
    orders['order_test_2'] = { amount: 500, status: 'created' };
    const webhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_test_2', order_id: 'order_test_2' } } },
    });
    res = await fetch(`${base}/api/payment/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'bad_sig',
      },
      body: webhookPayload,
    });
    assert.equal(res.status, 400);
    assert.equal(orders['order_test_2'].status, 'created');

    // 5. Webhook accepts valid signature and updates order idempotently
    const validSig = signWebhook(webhookPayload);
    res = await fetch(`${base}/api/payment/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validSig,
        'x-razorpay-event-id': 'evt_1',
      },
      body: webhookPayload,
    });
    assert.equal(res.status, 200);
    assert.equal(orders['order_test_2'].status, 'paid');
    assert.equal(orders['order_test_2'].paymentId, 'pay_test_2');

    // 6. Duplicate webhook delivery does not mutate or fail
    res = await fetch(`${base}/api/payment/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validSig,
        'x-razorpay-event-id': 'evt_1',
      },
      body: webhookPayload,
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { received: true, duplicate: true });

    // 7. payment.failed webhook cannot overwrite an already paid order
    const failedPayload = JSON.stringify({
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_test_2b', order_id: 'order_test_2' } } },
    });
    res = await fetch(`${base}/api/payment/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signWebhook(failedPayload),
        'x-razorpay-event-id': 'evt_2',
      },
      body: failedPayload,
    });
    assert.equal(res.status, 200);
    assert.equal(orders['order_test_2'].status, 'paid');
    assert.equal(orders['order_test_2'].paymentId, 'pay_test_2');

    console.log('All payment verification & webhook idempotency tests passed!');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
