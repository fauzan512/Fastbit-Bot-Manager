import type { Express } from "express";
import { createServer, type Server } from "http";

const FASTBIT_API_KEY = "3hy4F5HLbEDw9tB0rC5sKjsI6rvYxjDf";
const FASTBIT_BASE = "https://fastbit.tech";

const FB_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  "Accept": "application/json",
  "X-API-Key": FASTBIT_API_KEY,
  "Content-Type": "application/json",
};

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
