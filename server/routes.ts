import type { Express } from "express";
import { createServer, type Server } from "http";

const FASTBIT_API_KEY = "3hy4F5HLbEDw9tB0rC5sKjsI6rvYxjDf";
const FASTBIT_BASE = "https://fastbit.tech";
const ORDER_DURATION_MS = 20 * 60 * 1000;

const activeOrders = new Map<string, any>();

const FB_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
  "Accept": "application/json",
  "X-Api-Key": FASTBIT_API_KEY,
  "Content-Type": "application/json",
};

async function fastbitGet(path: string): Promise<any> {
  const res = await fetch(`${FASTBIT_BASE}${path}`, { headers: FB_HEADERS });
  return res.json();
}

async function fastbitPost(path: string, body: any): Promise<any> {
  const res = await fetch(`${FASTBIT_BASE}${path}`, {
    method: "POST",
    headers: FB_HEADERS,
    body: JSON.stringify(body),
  });
  return res.json();
}

function parseBalance(raw: any): number | null {
  if (!raw) return null;
  if (raw?.user?.active_balance) {
    const cleaned = raw.user.active_balance.replace(/[^0-9.]/g, "");
    return parseFloat(cleaned) || 0;
  }
  if (raw?.balance !== undefined) return parseFloat(raw.balance);
  if (raw?.data?.balance !== undefined) return parseFloat(raw.data.balance);
  return null;
}

function formatBalance(raw: any): string {
  if (raw?.user?.active_balance) return raw.user.active_balance;
  return "";
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {

  app.get("/api/balance", async (req, res) => {
    try {
      const data = await fastbitGet("/api/profile");
      const balance = parseBalance(data);
      const formatted = formatBalance(data);
      return res.json({
        balance,
        formatted,
        raw: data,
        bonus_balance: data?.user?.bonus_balance || null,
        user: data?.user ? {
          name: data.user.name,
          email: data.user.email,
        } : null,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/services", async (req, res) => {
    try {
      const data = await fastbitGet("/api/services");
      return res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/order", async (req, res) => {
    try {
      const { service_ids } = req.body;
      if (!service_ids || !Array.isArray(service_ids) || service_ids.length === 0) {
        return res.status(400).json({ error: "service_ids array required" });
      }

      const now = Date.now();
      const attempts: any[] = [];

      const endpoints = [
        { method: "POST", path: "/api/order", body: { service_ids } },
        { method: "POST", path: "/api/orders", body: { service_ids } },
        { method: "POST", path: "/api/buy", body: { service_ids } },
        { method: "POST", path: "/api/buy-number", body: { service_ids } },
        { method: "POST", path: "/api/services/order", body: { service_ids } },
        { method: "POST", path: "/api/multi-service", body: { service_ids } },
      ];

      let orderData: any = null;

      for (const ep of endpoints) {
        try {
          const r = await fetch(`${FASTBIT_BASE}${ep.path}`, {
            method: ep.method,
            headers: FB_HEADERS,
            body: JSON.stringify(ep.body),
          });
          const data = await r.json();
          attempts.push({ endpoint: ep.path, status: r.status, response: data });

          if (r.status === 200 && data?.id && data?.phone) {
            orderData = data;
            break;
          }
          if (r.status === 200 && data?.data?.id && data?.data?.phone) {
            orderData = data.data;
            break;
          }
          if (r.status !== 404 && !data?.message?.includes("could not be found")) {
            break;
          }
        } catch (e: any) {
          attempts.push({ endpoint: ep.path, error: e.message });
        }
      }

      if (!orderData) {
        return res.status(503).json({
          error: "API order endpoint not yet available. Please check your FastBit API documentation for the correct buy endpoint.",
          attempts,
          hint: "The FastBit API only exposes /api/profile and /api/services via X-Api-Key. The order endpoint may require different authentication or may not be publicly documented yet.",
        });
      }

      const order = {
        id: String(orderData.id),
        phone: String(orderData.phone),
        service_ids,
        status: "WAITING",
        sms: [],
        created_at: now,
        expires_at: now + ORDER_DURATION_MS,
        cost: orderData.cost || 0,
        can_cancel: true,
      };

      activeOrders.set(order.id, order);
      return res.json(order);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/order/:id/status", async (req, res) => {
    try {
      const { id } = req.params;
      const order = activeOrders.get(id);

      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      const now = Date.now();
      if (now > order.expires_at) {
        order.status = "EXPIRED";
        return res.json(order);
      }

      try {
        const data = await fastbitGet(`/api/order/${id}/status`);
        if (data?.sms && Array.isArray(data.sms)) {
          order.sms = data.sms;
          if (data.sms.length > 0) {
            order.status = "RECEIVED";
            order.can_cancel = false;
          }
        }
        if (data?.status) order.status = data.status.toUpperCase();
      } catch (_e) {}

      return res.json(order);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.delete("/api/order/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const order = activeOrders.get(id);

      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      if (!order.can_cancel) {
        return res.status(400).json({ error: "Cannot cancel - OTP already received" });
      }

      try {
        await fastbitPost(`/api/order/${id}/cancel`, {});
      } catch (_e) {}

      order.status = "CANCELLED";
      activeOrders.delete(id);
      return res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/orders", async (req, res) => {
    const orders = Array.from(activeOrders.values());
    return res.json(orders);
  });

  return httpServer;
}
