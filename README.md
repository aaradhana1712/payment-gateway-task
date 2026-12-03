# Payment Gateway Integration (TASK-WD-301)

Razorpay payment gateway integration with Node.js/Express backend order creation, client checkout modal, transaction status polling, cryptographic HMAC-SHA256 payment verification, and idempotent webhook handling.

## Features

- **Backend Order Creation (`POST /api/payment/create-order`)**: Creates a Razorpay order on the server using secret credentials and returns `order_id`, `amount`, and public `key`.
- **Client Checkout Modal (`public/index.html`)**: Triggers Razorpay Checkout on button click and polls `GET /api/payment/status/:orderId` if the modal is dismissed before callback completion.
- **Signature Verification (`POST /api/payment/verify`)**: Verifies `razorpay_signature` (`order_id|payment_id`) using `HMAC-SHA256` and `crypto.timingSafeEqual`.
- **Webhook Verification (`POST /api/payment/webhook`)**: Reads raw request body before `express.json()`, validates `x-razorpay-signature` via `HMAC-SHA256`, and updates order status idempotently.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a `.env` file from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Fill in your Razorpay Test Mode credentials (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`).

3. Start the server:
   ```bash
   npm start
   ```
   Open `http://localhost:5000` in your browser.

4. Run verification tests:
   ```bash
   npm test
   ```

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/payment/create-order` | Creates a Razorpay order (`₹500`) |
| `POST` | `/api/payment/verify` | Verifies client checkout `razorpay_signature` |
| `POST` | `/api/payment/webhook` | Verifies `x-razorpay-signature` & updates order idempotently |
| `GET` | `/api/payment/status/:orderId` | Returns current order status for client polling |

## Testing Webhooks with Razorpay

To receive live Razorpay webhooks on your local machine:
1. Expose your local port (e.g., via `ngrok http 5000`).
2. In Razorpay Dashboard (**Account & Settings → Webhooks**), add `https://<your-domain>/api/payment/webhook`.
3. Set the same secret in both Razorpay Dashboard and `RAZORPAY_WEBHOOK_SECRET` in `.env`, and subscribe to `payment.captured` (and optionally `payment.failed`).

## Test Payment Proof (Razorpay Test Mode)

Verified ₹500.00 test checkout flow with a captured payment (`pay_U7VtbzQsX2gsEV`) in Razorpay Test Mode:

![Razorpay Test Payment Captured](docs/razorpay-test-payment.png)

