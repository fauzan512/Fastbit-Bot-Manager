import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  Wallet,
  Smartphone,
  RefreshCw,
  XCircle,
  MessageSquare,
  Clock,
  Zap,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ExternalLink,
  ShoppingCart,
  Phone,
  User,
  Copy,
  Plus,
  QrCode,
} from "lucide-react";

interface SmsMessage {
  order_id: number;
  service: string;
  text: string;
  code: string | null;
  received_at: string;
}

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
  remaining_balance?: string;
}

const SERVICE_COLORS: Record<string, { text: string; bg: string }> = {
  Grab: { text: "text-green-400", bg: "bg-green-500/20 border-green-500/30" },
  OVO: { text: "text-purple-400", bg: "bg-purple-500/20 border-purple-500/30" },
};

function copyText(text: string) {
  navigator.clipboard.writeText(text).catch(() => {});
}

function Timer({ expiredAt, status }: { expiredAt: string; status: string }) {
  const [timeLeft, setTimeLeft] = useState(() =>
    Math.max(0, new Date(expiredAt).getTime() - Date.now())
  );

  useEffect(() => {
    if (status === "cancelled" || status === "expired") return;
    const interval = setInterval(() => {
      setTimeLeft(Math.max(0, new Date(expiredAt).getTime() - Date.now()));
    }, 1000);
    return () => clearInterval(interval);
  }, [expiredAt, status]);

  const totalMs = 20 * 60 * 1000;
  const minutes = Math.floor(timeLeft / 60000);
  const seconds = Math.floor((timeLeft % 60000) / 1000);
  const percent = Math.max(0, Math.min(100, (timeLeft / totalMs) * 100));
  const isUrgent = timeLeft < 5 * 60 * 1000 && timeLeft > 0;
  const expired = timeLeft === 0;

  if (status === "cancelled") {
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-sm">
        <XCircle className="w-4 h-4" />
        <span>Dibatalkan</span>
      </div>
    );
  }
  if (status === "expired" || expired) {
    return (
      <div className="flex items-center gap-2 text-destructive text-sm">
        <Clock className="w-4 h-4" />
        <span className="font-mono">Waktu habis</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className={`w-4 h-4 ${isUrgent ? "text-amber-400" : "text-primary"}`} />
          <span
            className={`text-base font-mono tabular-nums font-bold ${isUrgent ? "text-amber-400" : "text-foreground"}`}
          >
            {String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">dari 20:00</span>
      </div>
      <div className="w-full h-1.5 bg-secondary rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-1000 ${isUrgent ? "bg-amber-400" : "bg-primary"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; variant: any; icon: any }> = {
    active: { label: "Menunggu SMS", variant: "secondary", icon: Loader2 },
    received: { label: "SMS Diterima", variant: "default", icon: CheckCircle2 },
    cancelled: { label: "Dibatalkan", variant: "destructive", icon: XCircle },
    expired: { label: "Kadaluarsa", variant: "outline", icon: AlertCircle },
  };
  const cfg = map[status] || map.active;
  const Icon = cfg.icon;
  return (
    <Badge variant={cfg.variant} className="flex items-center gap-1 text-xs shrink-0">
      <Icon className={`w-3 h-3 ${status === "active" ? "animate-spin" : ""}`} />
      {cfg.label}
    </Badge>
  );
}

function OrderCard({
  order,
  onUpdate,
  onDelete,
}: {
  order: MultiOrder;
  onUpdate: (uuid: string, updated: Partial<MultiOrder>) => void;
  onDelete: (uuid: string) => void;
}) {
  const { toast } = useToast();
  const isActive = order.status === "active" || order.status === "received";

  useQuery({
    queryKey: ["/api/order", order.uuid, "status"],
    refetchInterval: order.status === "active" ? 4000 : order.status === "received" ? 7000 : false,
    enabled: isActive,
    queryFn: async () => {
      const res = await fetch(`/api/order/${order.uuid}/status`);
      const data = await res.json();
      const prevCount = order.sms.length;
      onUpdate(order.uuid, {
        status: data.status,
        sms: data.sms,
        can_cancel: data.can_cancel,
      });
      if (data.sms?.length > prevCount) {
        const newest = data.sms[data.sms.length - 1];
        toast({
          title: `SMS ${newest.service} Diterima!`,
          description: newest.code
            ? `Kode OTP: ${newest.code}`
            : newest.text.slice(0, 80),
        });
      }
      return data;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/order/${order.uuid}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Gagal membatalkan order");
      }
      return data;
    },
    onSuccess: () => {
      onUpdate(order.uuid, { status: "cancelled", can_cancel: false });
      queryClient.invalidateQueries({ queryKey: ["/api/balance"] });
      toast({ title: "Order dibatalkan", description: "Saldo akan dikembalikan otomatis." });
    },
    onError: (err: any) => {
      toast({ title: "Gagal membatalkan", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Card className="border-card-border bg-card">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {order.service_labels.map((label) => {
                const colors = SERVICE_COLORS[label] || { text: "text-foreground", bg: "bg-secondary" };
                return (
                  <span
                    key={label}
                    className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${colors.bg} ${colors.text}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                    {label}
                  </span>
                );
              })}
              <span className="text-xs text-muted-foreground">1 nomor</span>
            </div>
            <div
              className="flex items-center gap-2"
              data-testid={`text-phone-${order.uuid}`}
            >
              <Phone className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="font-mono text-base font-bold tracking-wide">{order.phone}</span>
              <button
                onClick={() => copyText(order.phone)}
                className="text-muted-foreground hover:text-foreground transition-colors"
                title="Copy nomor"
                data-testid={`button-copy-phone-${order.uuid}`}
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>
          <StatusBadge status={order.status} />
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {isActive && <Timer expiredAt={order.expired_at} status={order.status} />}

        {order.sms.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-wider">
              <MessageSquare className="w-3 h-3" />
              <span>SMS Masuk</span>
              <span className="ml-auto font-medium text-foreground">{order.sms.length} pesan</span>
            </div>
            {order.sms.map((msg, i) => {
              const colors = SERVICE_COLORS[msg.service] || { text: "text-foreground", bg: "bg-secondary border-border" };
              return (
                <div
                  key={i}
                  className={`rounded-md border p-3 flex flex-col gap-2 ${colors.bg}`}
                  data-testid={`sms-message-${order.uuid}-${i}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${colors.text}`}>
                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                      {msg.service}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-muted-foreground">
                        OTP #{i + 1}
                      </span>
                      {msg.code && (
                        <button
                          onClick={() => { copyText(msg.code!); }}
                          className="text-muted-foreground hover:text-foreground transition-colors"
                          title="Copy kode OTP"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  {msg.code ? (
                    <div
                      className={`font-mono text-2xl font-bold tracking-[0.3em] cursor-pointer select-all ${colors.text}`}
                      onClick={() => copyText(msg.code!)}
                      data-testid={`otp-code-${order.uuid}-${i}`}
                      title="Klik untuk copy"
                    >
                      {msg.code}
                    </div>
                  ) : (
                    <div className="text-sm font-medium text-foreground">{msg.text.slice(0, 60)}</div>
                  )}
                  {msg.text && (
                    <div className="text-xs text-muted-foreground break-words leading-relaxed border-t border-current/10 pt-2">
                      {msg.text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {order.status === "active" && (
          <div className="flex flex-col gap-2">
            {order.service_labels.map((label) => {
              const received = order.sms.some((s) => s.service === label);
              const colors = SERVICE_COLORS[label] || { text: "text-foreground", bg: "bg-secondary border-border" };
              return (
                <div
                  key={label}
                  className={`flex items-center gap-3 rounded-md border px-3 py-2 ${
                    received ? colors.bg : "bg-accent/20 border-card-border"
                  }`}
                >
                  {received ? (
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${colors.text}`} />
                  ) : (
                    <div className="flex gap-0.5 shrink-0">
                      {[0, 1, 2].map((i) => (
                        <div
                          key={i}
                          className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                          style={{ animationDelay: `${i * 0.15}s` }}
                        />
                      ))}
                    </div>
                  )}
                  <span className={`text-sm font-medium ${received ? colors.text : "text-muted-foreground"}`}>
                    {label}
                  </span>
                  <span className="text-xs text-muted-foreground ml-auto">
                    {received
                      ? `${order.sms.filter((s) => s.service === label).length} OTP diterima`
                      : "Menunggu SMS..."}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            {order.can_cancel && isActive && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => cancelMutation.mutate()}
                disabled={cancelMutation.isPending}
                data-testid={`button-cancel-${order.uuid}`}
              >
                {cancelMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 mr-1.5" />
                )}
                Batalkan
              </Button>
            )}
            {!order.can_cancel && isActive && (
              <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                Masih bisa terima SMS lanjutan
              </span>
            )}
            {!isActive && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onDelete(order.uuid)}
                className="text-muted-foreground hover:text-destructive hover:bg-destructive/10 gap-1.5"
                data-testid={`button-delete-${order.uuid}`}
              >
                <XCircle className="w-3.5 h-3.5" />
                Hapus
              </Button>
            )}
          </div>
          <div className="flex flex-col items-end gap-0.5">
            <span className="text-xs font-medium text-muted-foreground">
              Rp {order.price_total.toLocaleString("id-ID")}
            </span>
            <span className="text-xs text-muted-foreground font-mono opacity-60">
              #{order.uuid.slice(-8)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

const ORDERS_STORAGE_KEY = "fastbit_orders";

function loadOrdersFromStorage(): MultiOrder[] {
  try {
    const raw = localStorage.getItem(ORDERS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function Home() {
  const { toast } = useToast();
  const [orders, setOrders] = useState<MultiOrder[]>(() => loadOrdersFromStorage());

  // Persist orders to localStorage whenever they change
  useEffect(() => {
    localStorage.setItem(ORDERS_STORAGE_KEY, JSON.stringify(orders));
  }, [orders]);

  // On mount: restore any active/received orders to the backend in-memory map
  useEffect(() => {
    const restorable = orders.filter(
      (o) => (o.status === "active" || o.status === "received") &&
              new Date(o.expired_at) > new Date()
    );
    restorable.forEach((order) => {
      fetch("/api/order/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(order),
      }).catch(() => {});
    });
  }, []); // only on mount

  const updateOrder = (uuid: string, updated: Partial<MultiOrder>) => {
    setOrders((prev) => prev.map((o) => (o.uuid === uuid ? { ...o, ...updated } : o)));
  };

  const deleteOrder = (uuid: string) => {
    setOrders((prev) => prev.filter((o) => o.uuid !== uuid));
  };

  const { data: balanceData, isLoading: balanceLoading, refetch: refetchBalance } = useQuery({
    queryKey: ["/api/balance"],
    refetchInterval: 60000,
    queryFn: async () => {
      const res = await fetch("/api/balance");
      return res.json();
    },
  });

  const buyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/order", {});
      return res.json();
    },
    onSuccess: (data: any) => {
      if (data.error) {
        toast({ title: "Gagal membeli OTP", description: data.error, variant: "destructive" });
        return;
      }
      setOrders((prev) => [data as MultiOrder, ...prev]);
      queryClient.invalidateQueries({ queryKey: ["/api/balance"] });
      toast({
        title: "Order berhasil!",
        description: `Nomor ${data.phone} siap untuk ${data.service_labels?.join(" & ")}`,
      });
    },
    onError: (err: any) => {
      toast({
        title: "Gagal membeli OTP",
        description: err.message || "Terjadi kesalahan. Periksa saldo Anda.",
        variant: "destructive",
      });
    },
  });

  const [topupOpen, setTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState("");
  const [topupStep, setTopupStep] = useState<"amount" | "qr">("amount");
  const [qrData, setQrData] = useState<{ qr_image_url: string | null; payment_url: string; deposit_id: string } | null>(null);

  const QUICK_AMOUNTS = [10000, 25000, 50000, 100000, 500000, 1000000];

  const depositMutation = useMutation({
    mutationFn: async (amount: number) => {
      const res = await apiRequest("POST", "/api/deposit", { amount });
      return res.json();
    },
    onSuccess: (data: any) => {
      if (data.error) {
        toast({ title: "Gagal topup", description: data.error, variant: "destructive" });
        return;
      }
      setQrData({ qr_image_url: data.qr_image_url, payment_url: data.payment_url, deposit_id: data.deposit_id });
      setTopupStep("qr");
    },
    onError: (err: any) => {
      toast({ title: "Gagal topup", description: err.message || "Terjadi kesalahan", variant: "destructive" });
    },
  });

  function handleTopupSubmit() {
    const num = parseInt(topupAmount.replace(/\D/g, ""), 10);
    if (!num || num < 10000) {
      toast({ title: "Jumlah tidak valid", description: "Minimum topup Rp 10.000", variant: "destructive" });
      return;
    }
    depositMutation.mutate(num);
  }

  function handleTopupClose() {
    setTopupOpen(false);
    setTopupStep("amount");
    setTopupAmount("");
    setQrData(null);
  }

  const activeOrders = orders.filter((o) => o.status === "active" || o.status === "received");
  const finishedOrders = orders.filter((o) => o.status === "cancelled" || o.status === "expired");

  const formattedBalance = balanceData?.formatted;
  const bonusBalance = balanceData?.bonus_balance;
  const userName = balanceData?.user?.name;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-sm">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-primary flex items-center justify-center">
              <Zap className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-bold text-base tracking-tight">FastBit OTP Bot</span>
          </div>
          <div className="flex items-center gap-3">
            {userName && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <User className="w-3 h-3" />
                <span>{userName}</span>
              </div>
            )}
            <a
              href="https://fastbit.tech"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted-foreground flex items-center gap-1 hover:text-foreground transition-colors"
              data-testid="link-fastbit"
            >
              fastbit.tech
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Card className="border-card-border bg-card">
            <CardContent className="pt-5 pb-5">
              <div className="flex items-center justify-between gap-4 mb-4">
                <div className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground uppercase tracking-wider">Saldo Aktif</span>
                  {balanceLoading ? (
                    <div className="h-7 w-32 bg-secondary animate-pulse rounded-md" />
                  ) : formattedBalance ? (
                    <span className="text-xl font-bold tabular-nums" data-testid="text-balance">
                      {formattedBalance}
                    </span>
                  ) : (
                    <span className="text-base text-destructive">Gagal memuat</span>
                  )}
                  {bonusBalance && bonusBalance !== "Rp 0" && (
                    <span className="text-xs text-muted-foreground">Bonus: {bonusBalance}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => refetchBalance()}
                    data-testid="button-refresh-balance"
                    title="Refresh saldo"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </Button>
                  <div className="w-10 h-10 rounded-lg bg-accent flex items-center justify-center">
                    <Wallet className="w-5 h-5 text-accent-foreground" />
                  </div>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="w-full gap-2"
                onClick={() => setTopupOpen(true)}
                data-testid="button-topup"
              >
                <Plus className="w-3.5 h-3.5" />
                Topup Saldo
              </Button>
            </CardContent>
          </Card>

          <Card className="border-card-border bg-card">
            <CardContent className="pt-5 pb-5">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <span className="text-xs text-muted-foreground uppercase tracking-wider">
                    Beli OTP Multi-Service
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5 bg-green-500/10 border border-green-500/20 rounded-full px-3 py-1">
                      <span className="text-xs font-medium text-green-400">Grab</span>
                    </div>
                    <span className="text-muted-foreground text-xs">+</span>
                    <div className="flex items-center gap-1.5 bg-purple-500/10 border border-purple-500/20 rounded-full px-3 py-1">
                      <span className="text-xs font-medium text-purple-400">OVO</span>
                    </div>
                    <span className="text-xs text-muted-foreground">1 nomor</span>
                  </div>
                </div>
                <Button
                  onClick={() => buyMutation.mutate()}
                  disabled={buyMutation.isPending}
                  className="w-full gap-2"
                  data-testid="button-buy-otp"
                >
                  {buyMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShoppingCart className="w-4 h-4" />
                  )}
                  {buyMutation.isPending ? "Memproses..." : "Beli OTP Sekarang"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-muted-foreground" />
            <h2 className="font-semibold text-sm">Order Aktif</h2>
            {activeOrders.length > 0 && (
              <Badge variant="secondary" className="text-xs">
                {activeOrders.length}
              </Badge>
            )}
          </div>

          {activeOrders.length === 0 && finishedOrders.length === 0 && (
            <Card className="border-card-border bg-card border-dashed">
              <CardContent className="py-10 flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-xl bg-accent flex items-center justify-center">
                  <MessageSquare className="w-6 h-6 text-muted-foreground" />
                </div>
                <div className="flex flex-col items-center gap-1 text-center">
                  <span className="text-sm font-medium">Belum ada order</span>
                  <span className="text-xs text-muted-foreground max-w-xs">
                    Klik tombol di atas untuk mendapatkan nomor virtual Grab & OVO secara bersamaan
                  </span>
                </div>
                <Button
                  onClick={() => buyMutation.mutate()}
                  disabled={buyMutation.isPending}
                  variant="outline"
                  size="sm"
                  className="gap-2 mt-1"
                  data-testid="button-buy-otp-empty"
                >
                  {buyMutation.isPending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShoppingCart className="w-3.5 h-3.5" />
                  )}
                  Beli OTP Pertama
                </Button>
              </CardContent>
            </Card>
          )}

          {activeOrders.length > 0 && (
            <div className="flex flex-col gap-3">
              {activeOrders.map((order) => (
                <OrderCard key={order.uuid} order={order} onUpdate={updateOrder} onDelete={deleteOrder} />
              ))}
            </div>
          )}
        </div>

        {finishedOrders.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-muted-foreground" />
              <h2 className="font-semibold text-sm text-muted-foreground">Riwayat</h2>
              <Badge variant="outline" className="text-xs">
                {finishedOrders.length}
              </Badge>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto text-xs text-muted-foreground hover:text-destructive h-7 px-2"
                onClick={() => setOrders((prev) => prev.filter((o) => o.status === "active" || o.status === "received"))}
                data-testid="button-clear-history"
              >
                <XCircle className="w-3 h-3 mr-1" />
                Hapus Semua
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              {finishedOrders.map((order) => (
                <OrderCard key={order.uuid} order={order} onUpdate={updateOrder} onDelete={deleteOrder} />
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-border pt-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { icon: Clock, label: "Durasi", value: "20 menit" },
              { icon: MessageSquare, label: "OTP", value: "Tidak terbatas" },
              { icon: RefreshCw, label: "Refund", value: "Auto jika cancel" },
              { icon: Zap, label: "Status", value: "Real-time" },
            ].map(({ icon: Icon, label, value }) => (
              <div
                key={label}
                className="flex flex-col gap-1 p-3 rounded-md bg-card border border-card-border"
              >
                <Icon className="w-3.5 h-3.5 text-muted-foreground mb-0.5" />
                <span className="text-xs font-medium">{value}</span>
                <span className="text-xs text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </main>

      <Dialog open={topupOpen} onOpenChange={(open) => { if (!open) handleTopupClose(); }}>
        <DialogContent className="max-w-sm" data-testid="dialog-topup">
          {topupStep === "amount" ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-primary" />
                  Topup Saldo
                </DialogTitle>
                <DialogDescription>
                  Pilih nominal dan bayar via QRIS ISKAPAY.
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col gap-4 pt-1">
                <div className="grid grid-cols-3 gap-2">
                  {QUICK_AMOUNTS.map((amt) => {
                    const label = amt >= 1000000
                      ? `Rp ${amt / 1000000}jt`
                      : `Rp ${(amt / 1000).toFixed(0)}rb`;
                    const selected = topupAmount === String(amt);
                    return (
                      <button
                        key={amt}
                        onClick={() => setTopupAmount(String(amt))}
                        data-testid={`button-amount-${amt}`}
                        className={`rounded-md border py-2 px-1 text-xs font-medium transition-colors ${
                          selected
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-muted-foreground">Atau masukkan nominal lain</span>
                  <Input
                    type="number"
                    placeholder="Contoh: 75000"
                    value={topupAmount}
                    onChange={(e) => setTopupAmount(e.target.value)}
                    min={10000}
                    max={9500000}
                    data-testid="input-topup-amount"
                  />
                  {topupAmount && parseInt(topupAmount, 10) >= 10000 && (
                    <span className="text-xs text-muted-foreground">
                      Total: Rp {parseInt(topupAmount, 10).toLocaleString("id-ID")}
                    </span>
                  )}
                </div>

                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={handleTopupClose}
                    disabled={depositMutation.isPending}
                  >
                    Batal
                  </Button>
                  <Button
                    className="flex-1 gap-2"
                    onClick={handleTopupSubmit}
                    disabled={depositMutation.isPending || !topupAmount}
                    data-testid="button-topup-confirm"
                  >
                    {depositMutation.isPending ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Memproses...
                      </>
                    ) : (
                      <>
                        <QrCode className="w-4 h-4" />
                        Lanjut ke QRIS
                      </>
                    )}
                  </Button>
                </div>

                <p className="text-[11px] text-muted-foreground text-center leading-relaxed">
                  Min. Rp 10.000 · Maks. Rp 9.500.000 · Pembayaran aman via ISKAPAY
                </p>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-green-500" />
                  Scan QRIS untuk Bayar
                </DialogTitle>
                <DialogDescription>
                  Scan kode QR di bawah dengan aplikasi e-wallet atau m-banking.
                </DialogDescription>
              </DialogHeader>

              <div className="flex flex-col items-center gap-4 pt-1">
                {qrData?.qr_image_url ? (
                  <div className="rounded-xl border border-border bg-white p-3">
                    <img
                      src={qrData.qr_image_url}
                      alt="QRIS Payment Code"
                      className="w-56 h-56 object-contain"
                      data-testid="img-qris-code"
                    />
                  </div>
                ) : (
                  <div className="w-56 h-56 flex items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground text-sm">
                    QR tidak tersedia
                  </div>
                )}

                <div className="w-full rounded-lg bg-muted/40 p-3 text-center">
                  <p className="text-xs text-muted-foreground">Nominal Pembayaran</p>
                  <p className="text-lg font-bold text-foreground">
                    Rp {parseInt(topupAmount, 10).toLocaleString("id-ID")}
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">ID: {qrData?.deposit_id}</p>
                </div>

                <div className="flex flex-col gap-2 w-full">
                  {qrData?.payment_url && (
                    <a
                      href={qrData.payment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full"
                      data-testid="link-iskapay-payment"
                    >
                      <Button variant="outline" className="w-full gap-2 text-sm">
                        <ExternalLink className="w-4 h-4" />
                        Buka Halaman ISKAPAY
                      </Button>
                    </a>
                  )}
                  <Button
                    variant="ghost"
                    className="w-full text-muted-foreground text-sm"
                    onClick={handleTopupClose}
                    data-testid="button-topup-done"
                  >
                    Selesai / Tutup
                  </Button>
                </div>

                <p className="text-[11px] text-muted-foreground text-center">
                  Saldo akan otomatis terisi setelah pembayaran berhasil diverifikasi.
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
