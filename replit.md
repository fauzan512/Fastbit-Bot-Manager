# FastBit OTP Bot

Web app for automated OTP buying from FastBit.tech API.

## Features
- Balance display with auto-refresh every 30 seconds
- Topup button linking to FastBit deposit page
- Multi-service OTP buying (Grab + OVO on same number)
- Real-time 20-minute countdown timer per order
- SMS inbox that auto-polls every 3 seconds
- Cancel order functionality (only available before first OTP received)
- Dark theme UI

## Architecture
- **Frontend**: React + TanStack Query + Shadcn UI + Tailwind (dark theme forced)
- **Backend**: Express.js proxy routes to FastBit API
- **API Key**: `3hy4F5HLbEDw9tB0rC5sKjsI6rvYxjDf`

## FastBit API Proxy Routes
- `GET /api/balance` → FastBit balance
- `POST /api/order` → Buy multi-service OTP (Grab + OVO)
- `GET /api/order/:id/status` → Poll order status + SMS
- `DELETE /api/order/:id` → Cancel order
- `GET /api/orders` → List active orders (in-memory)

## FastBit API Format
The backend tries sms-activate compatible format:
- Base URL: `https://fastbit.tech/stubs/handler.php`
- Balance: `?action=getBalance&api_key=KEY`
- Multi buy: `?action=getMultiServiceNumber&services=go,ov&api_key=KEY`
- Get status: `?action=getStatus&id=ID&api_key=KEY`
- Cancel: `?action=setStatus&id=ID&status=8&api_key=KEY`

## Notes
- Orders stored in-memory (lost on restart)
- Order duration: 20 minutes
- Services: Grab (code: "go"), OVO (code: "ov")
- Topup link: https://fastbit.tech/deposit
