import type { Express } from "express";
import { createServer, type Server } from "http";

const FASTBIT_API_KEY = "3hy4F5HLbEDw9tB0rC5sKjsI6rvYxjDf";
const FASTBIT_BASE = "https://fastbit.tech";
const FB_EMAIL = "fauzan.rebel512@gmail.com";
const FB_PASSWORD = "Fauzan512!";

const FB_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  "Accept": "application/json",
  "X-API-Key": FASTBIT_API_KEY,
  "Content-Type": "application/json",
};

// Session cache for web login (for deposit)
let cachedSession: string | null = null;

async function getFastbitSession(): Promise<string> {
  if (cachedSession) {
    // Validate the cached session by checking the deposit page
    try {
      const check = await fetch(`${FASTBIT_BASE}/deposit/index`, {
        headers: { "User-Agent": FB_HEADERS["User-Agent"], Cookie: `fastbit_session=${cachedSession}` },
        redirect: "manual",
      });
      if (check.status === 200) return cachedSession;
    } catch (_) {}
  }

  // Login fresh
  const loginPage = await fetch(`${FASTBIT_BASE}/login`, {
    headers: { "User-Agent": FB_HEADERS["User-Agent"] },
  });
  const loginHtml = await loginPage.text();
  const csrf = loginHtml.match(/<meta name="csrf-token" content="([^"]+)"/)?.[1];
  const sessionCookie = loginPage.headers.get("set-cookie")?.match(/fastbit_session=([^;]+)/)?.[1];
  if (!csrf || !sessionCookie) throw new Error("Could not get login page CSRF");

  const loginRes = await fetch(`${FASTBIT_BASE}/login`, {
    method: "POST",
    headers: {
      "User-Agent": FB_HEADERS["User-Agent"],
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: `fastbit_session=${sessionCookie}`,
      Origin: FASTBIT_BASE,
      Referer: `${FASTBIT_BASE}/login`,
    },
    body: new URLSearchParams({ _token: csrf, email: FB_EMAIL, password: FB_PASSWORD }).toString(),
    redirect: "manual",
  });

  const newSession = loginRes.headers.get("set-cookie")?.match(/fastbit_session=([^;]+)/)?.[1] || sessionCookie;
  cachedSession = newSession;
  return newSession;
}

// Multi-service IDs (from FastBit provider database)
const GRAB_SERVICE_IDS = [140088, 147038];
const OVO_SERVICE_IDS = [140374, 145544];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// In-memory multi-order groups (each group has 2 real orders: Grab + OVO)
interface MultiOrder {
  uuid: string;
  phone: string;
  order_ids: number[];
  service_labels: string[];
  status: "active" | "received" | "cancelled" | "expired";
  sms: SmsMessage[];
  can_cancel: boolean;
  created_at: string;
  expired_at: string;
  price_total: number;
}

interface SmsMessage {
  order_id: number;
  service: string;
  text: string;
  code: string | null;
  received_at: string;
}

const multiOrders = new Map<string, MultiOrder>();

async function fastbitGet(path: string): Promise<any> {
  const res = await fetch(`${FASTBIT_BASE}${path}`, { headers: FB_HEADERS });
  return res.json();
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {

  app.get("/api/balance", async (_req, res) => {
    try {
      const data = await fastbitGet("/api/profile");
      if (data?.status === 200 && data?.user) {
        return res.json({
          balance: parseFloat(data.user.active_balance?.replace(/[^0-9.,]/g, "").replace(/\./g, "") || "0"),
          formatted: data.user.active_balance,
          bonus_balance: data.user.bonus_balance,
          user: { name: data.user.name, email: data.user.email },
        });
      }
      return res.status(502).json({ error: "Failed to load balance", raw: data });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/order", async (_req, res) => {
    try {
      const grabId = pickRandom(GRAB_SERVICE_IDS);
      const ovoId = pickRandom(OVO_SERVICE_IDS);

      const orderRes = await fetch(`${FASTBIT_BASE}/api/virtual-number/generate-order-multiservices`, {
        method: "POST",
        headers: FB_HEADERS,
        body: JSON.stringify({
          otp_service_ids: [grabId, ovoId],
          operator: "random",
        }),
      });

      const data = await orderRes.json();

      if (!data.success || !data.data) {
        return res.status(422).json({
          error: data.message || "Order failed",
          details: data.errors || null,
        });
      }

      const { orders, phone_number, balance_info } = data.data;
      const uuid = orders[0]?.order_uuid || `FB-${Date.now()}`;
      const expiredAt = orders[0]?.expires_at || new Date(Date.now() + 20 * 60 * 1000).toISOString();

      const multiOrder: MultiOrder = {
        uuid,
        phone: phone_number,
        order_ids: orders.map((o: any) => o.order_id),
        service_labels: orders.map((o: any) => {
          const sid = o.service_id;
          if (OVO_SERVICE_IDS.includes(sid)) return "OVO";
          if (GRAB_SERVICE_IDS.includes(sid)) return "Grab";
          return `Service ${sid}`;
        }),
        status: "active",
        sms: [],
        can_cancel: true,
        created_at: new Date().toISOString(),
        expired_at: expiredAt,
        price_total: orders.reduce((s: number, o: any) => s + (o.price || 0), 0),
      };

      multiOrders.set(uuid, multiOrder);

      return res.json({
        uuid,
        phone: phone_number,
        order_ids: multiOrder.order_ids,
        service_labels: multiOrder.service_labels,
        status: multiOrder.status,
        sms: [],
        can_cancel: true,
        created_at: multiOrder.created_at,
        expired_at: expiredAt,
        price_total: multiOrder.price_total,
        remaining_balance: balance_info?.remaining_balance?.currencies,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/order/:uuid/status", async (req, res) => {
    try {
      const { uuid } = req.params;
      const group = multiOrders.get(uuid);
      if (!group) return res.status(404).json({ error: "Order not found" });

      if (group.status === "cancelled" || group.status === "expired") {
        return res.json(group);
      }

      const now = new Date();
      const expired = new Date(group.expired_at) < now;
      if (expired) {
        group.status = "expired";
        return res.json(group);
      }

      let newMessages: SmsMessage[] = [];
      let canCancel = true;

      for (const orderId of group.order_ids) {
        try {
          const statusData = await fastbitGet(`/api/virtual-number/orders/${orderId}`);
          if (!statusData?.success || !statusData?.data) continue;

          const od = statusData.data;
          if (od.meta?.can_cancel === false) canCancel = false;

          // Use the pre-normalized service label (e.g. "Grab", "OVO") from the group
          const serviceLabel = group.service_labels[group.order_ids.indexOf(orderId)] || od.service?.name || "Service";

          const msgs: any[] = od.sms?.new_messages || [];
          for (const msg of msgs) {
            const msgText = msg.sms_text || msg.text || "";
            const alreadyHas = group.sms.some(
              (s) => s.order_id === orderId && s.text === msgText
            );
            if (!alreadyHas) {
              const code = extractOtpCode(msgText);
              newMessages.push({
                order_id: orderId,
                service: serviceLabel,
                text: msgText,
                code,
                received_at: msg.received_at || new Date().toISOString(),
              });
            }
          }
        } catch (_e) {}
      }

      if (newMessages.length > 0) {
        group.sms.push(...newMessages);
        group.status = "received";
        group.can_cancel = false;
      } else {
        group.can_cancel = canCancel;
      }

      return res.json(group);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/order/:uuid/cancel", async (req, res) => {
    try {
      const { uuid } = req.params;
      const group = multiOrders.get(uuid);
      if (!group) return res.status(404).json({ error: "Order not found" });
      if (!group.can_cancel) return res.status(400).json({ error: "Cannot cancel — OTP already received" });

      const results: any[] = [];
      for (const orderId of group.order_ids) {
        try {
          const r = await fastbitGet(`/api/virtual-number/orders/${orderId}/cancel`);
          results.push({ order_id: orderId, success: r.success, message: r.message });
        } catch (e: any) {
          results.push({ order_id: orderId, error: e.message });
        }
      }

      const allSuccess = results.every((r) => r.success !== false);
      if (allSuccess) {
        group.status = "cancelled";
        multiOrders.delete(uuid);
        return res.json({ success: true, results });
      } else {
        return res.status(400).json({
          error: results.find((r) => r.message)?.message || "Cancel failed",
          results,
        });
      }
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/orders", async (_req, res) => {
    return res.json(Array.from(multiOrders.values()));
  });

  // Restore an order from client localStorage into the in-memory map (used after page refresh)
  app.post("/api/order/restore", (req, res) => {
    const order = req.body;
    if (!order?.uuid || !Array.isArray(order?.order_ids) || !order.order_ids.length) {
      return res.status(400).json({ error: "Invalid order data" });
    }
    if (!multiOrders.has(order.uuid)) {
      multiOrders.set(order.uuid, order);
    }
    return res.json({ ok: true });
  });

  app.post("/api/deposit", async (req, res) => {
    try {
      const { amount } = req.body;
      const numAmount = parseInt(amount, 10);
      if (!numAmount || numAmount < 10000 || numAmount > 9500000) {
        return res.status(400).json({ error: "Jumlah tidak valid. Min Rp 10.000, Max Rp 9.500.000" });
      }

      const session = await getFastbitSession();

      // Get deposit page — collect session + XSRF-TOKEN cookies and hidden _token field
      const depRes = await fetch(`${FASTBIT_BASE}/deposit/index`, {
        headers: {
          "User-Agent": FB_HEADERS["User-Agent"],
          Cookie: `fastbit_session=${session}`,
        },
      });
      const depHtml = await depRes.text();

      // Use the _token from the hidden input (most reliable)
      const formToken = depHtml.match(/<input[^>]*name="_token"[^>]*value="([^"]+)"/)?.[1]
        || depHtml.match(/<meta name="csrf-token" content="([^"]+)"/)?.[1];
      if (!formToken) {
        cachedSession = null;
        return res.status(502).json({ error: "Gagal mengambil halaman deposit. Coba lagi." });
      }

      // Collect fresh session + XSRF-TOKEN cookies from deposit page response
      const rawCookies = depRes.headers.get("set-cookie") || "";
      const freshSession = rawCookies.match(/fastbit_session=([^;]+)/)?.[1] || session;
      const xsrfToken = rawCookies.match(/XSRF-TOKEN=([^;]+)/)?.[1];
      if (freshSession !== session) cachedSession = freshSession;

      const cookieHeader = [
        `fastbit_session=${freshSession}`,
        xsrfToken ? `XSRF-TOKEN=${xsrfToken}` : null,
      ].filter(Boolean).join("; ");

      // Submit deposit form (payment_method 12 = QRIS via ISKAPAY)
      const storeRes = await fetch(`${FASTBIT_BASE}/deposit/store`, {
        method: "POST",
        headers: {
          "User-Agent": FB_HEADERS["User-Agent"],
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookieHeader,
          Origin: FASTBIT_BASE,
          Referer: `${FASTBIT_BASE}/deposit/index`,
        },
        body: new URLSearchParams({
          _token: formToken,
          amount: String(numAmount),
          currency: "IDR",
          payment_method: "12",
        }).toString(),
        redirect: "manual",
      });

      let depositShowUrl = storeRes.headers.get("location");
      if (!depositShowUrl || !depositShowUrl.includes("/deposit/show/")) {
        if (depositShowUrl?.includes("/deposit/index")) {
          // There's already a pending deposit — find its show URL from the index page
          const idxRes = await fetch(`${FASTBIT_BASE}/deposit/index`, {
            headers: { "User-Agent": FB_HEADERS["User-Agent"], Cookie: `fastbit_session=${freshSession}` },
          });
          const idxHtml = await idxRes.text();
          const pendingMatch = idxHtml.match(/\/deposit\/show\/(FSTBT[0-9]+)/);
          if (pendingMatch) {
            depositShowUrl = `${FASTBIT_BASE}/deposit/show/${pendingMatch[1]}`;
          } else {
            return res.status(409).json({
              error: "Ada deposit pending, tapi tidak bisa menemukan detailnya. Buka fastbit.tech/deposit/index untuk melihat.",
            });
          }
        } else {
          const body = await storeRes.text();
          return res.status(502).json({ error: "Gagal membuat order deposit", detail: body.slice(0, 300) });
        }
      }

      // Fetch the deposit show page server-side to extract ISKAPAY direct payment URL
      // (user's browser doesn't have our FastBit session cookie)
      const showRes = await fetch(depositShowUrl, {
        headers: {
          "User-Agent": FB_HEADERS["User-Agent"],
          Cookie: `fastbit_session=${freshSession}`,
        },
      });
      const showHtml = await showRes.text();

      // Extract ISKAPAY direct payment URL (no FastBit login needed)
      const iskapayMatch = showHtml.match(/https?:\/\/wallet\.iskapay\.com\/payment\/[A-Z0-9]+/);
      const qrImageMatch = showHtml.match(/https?:\/\/pg-iskapay\.com\/storage\/qrcodes\/[^\s"'<]+\.png/);
      const depositId = depositShowUrl.match(/FSTBT[0-9]+/)?.[0];

      return res.json({
        deposit_id: depositId,
        payment_url: iskapayMatch?.[0] || depositShowUrl,
        qr_image_url: qrImageMatch?.[0] || null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return httpServer;
}

function extractOtpCode(text: string): string | null {
  const patterns = [
    /\b(\d{4,8})\b(?=\s*(?:adalah|is|:|\s*$))/i,
    /kode.*?(\d{4,8})/i,
    /code.*?(\d{4,8})/i,
    /otp.*?(\d{4,8})/i,
    /verif.*?(\d{4,8})/i,
    /\b(\d{6})\b/,
    /\b(\d{4})\b/,
    /\b(\d{5})\b/,
    /\b(\d{7,8})\b/,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m[1];
  }
  return null;
}
