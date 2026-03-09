import { z } from "zod";

export const orderStatusSchema = z.enum([
  "WAITING",
  "RECEIVED",
  "CANCELLED",
  "EXPIRED",
  "CANCEL_PENDING",
]);

export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const smsMessageSchema = z.object({
  code: z.string(),
  text: z.string(),
  created_at: z.string().optional(),
});

export const activeOrderSchema = z.object({
  id: z.string(),
  phone: z.string(),
  service: z.string(),
  services: z.array(z.string()),
  status: orderStatusSchema,
  sms: z.array(smsMessageSchema),
  created_at: z.number(),
  expires_at: z.number(),
  cost: z.number(),
  can_cancel: z.boolean(),
});

export type SmsMessage = z.infer<typeof smsMessageSchema>;
export type ActiveOrder = z.infer<typeof activeOrderSchema>;

export const buyOrderSchema = z.object({
  services: z.array(z.string()).min(1).max(2),
});

export type BuyOrderInput = z.infer<typeof buyOrderSchema>;
