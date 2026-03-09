# FastBit OTP Bot

Web app for automated OTP buying from FastBit.tech API.

## Features
- Balance display with auto-refresh (real data from FastBit API)
- Topup button linking to FastBit deposit page
- Multi-service OTP buying (Grab + OVO simultaneously on one phone number)
- Real-time 20-minute countdown timer per order
- SMS inbox with auto-polling every 4 seconds
- Cancel order functionality (available before first OTP received; min 60 seconds after creation)
- Dark theme UI (always forced)

## Architecture
- **Frontend**: React + TanStack Query + Shadcn UI + Tailwind CSS
- **Backend**: Express.js proxy to FastBit REST API
- **Auth**: X-API-Key header: `3hy4F5HLbEDw9tB0rC5sKjsI6rvYxjDf`
- **Storage**: In-memory (orders lost on restart)

## Working FastBit API Endpoints

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/profile` | User balance and profile |
| GET | `/api/services` | List of all 1430+ services |
| POST | `/api/virtual-number/generate-order-multiservices` | Create multi-service order |
| GET | `/api/virtual-number/orders/{order_id}` | Get order status + SMS |
| GET | `/api/virtual-number/orders/{order_id}/cancel` | Cancel order (GET!) |

## Multi-Service Order Details
- **Body**: `{ otp_service_ids: [grabId, ovoId], operator: "random" }`
- **Grab service IDs** (from provider DB): `[140088, 147038]`
- **OVO service IDs** (from provider DB): `[140374, 145544]`
- Response returns shared phone number + 2 separate order_ids
- Cancel requires order to be at least 60 seconds old

## App API Routes
- `GET /api/balance` → FastBit balance + user info
- `POST /api/order` → Buy Grab+OVO on same number
- `GET /api/order/:uuid/status` → Poll status + new SMS messages
- `POST /api/order/:uuid/cancel` → Cancel both orders in group
- `GET /api/orders` → List in-memory orders

## Order Data Structure
Each multi-order group has a `uuid` (shared FastBit order_uuid), phone number,
array of `order_ids` (one per service), `service_labels` (["OVO", "Grab"]),
SMS messages with extracted OTP codes, and expiration time.

## Notes
- Balance format: "Rp X.XXX" (Indonesian Rupiah with period as thousands separator)
- Order duration: 20 minutes
- Topup URL: https://fastbit.tech/deposit/index
- Page discovered via: https://fastbit.tech/multiservices
