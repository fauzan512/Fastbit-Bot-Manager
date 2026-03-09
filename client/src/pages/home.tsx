import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  ChevronDown,
  ChevronUp,
} from "lucide-react";

function formatPhone(phone: string) {
  const clean = phone.replace(/\D/g, "");
  if (clean.startsWith("62")) return `+${clean}`;
  if (clean.startsWith("0")) return `+62${clean.slice(1)}`;
  return `+${clean}`;
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text).catch(() => {});
}

function Timer({ expiresAt, status }: { expiresAt: number; status: string }) {
  const [timeLeft, setTimeLeft] = useState(Math.max(0, expiresAt - Date.now()));

  useEffect(() => {
    if (status === "CANCELLED" || status === "EXPIRED") return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, expiresAt - Date.now());
      setTimeLeft(remaining);
    }, 1000);
    return () => clearInterval(interval);
  }, [expiresAt, status]);

  const totalMs = 20 * 60 * 1000;
  const minutes = Math.floor(timeLeft / 60000);
  const seconds = Math.floor((timeLeft % 60000) / 1000);
  const percent = Math.max(0, Math.min(100, (timeLeft / totalMs) * 100));
  const isUrgent = timeLeft < 5 * 60 * 1000 && timeLeft > 0;
  const expired = timeLeft === 0;

  if (status === "CANCELLED") {
    return (
      <div className="flex items-center gap-2 text-muted-foreground text-sm">
        <XCircle className="w-4 h-4" />
        <span>Dibatalkan</span>
      </div>
    );
  }

  if (status === "EXPIRED" || expired) {
    return (
      <div className="flex items-center gap-2 text-destructive text-sm">
        <Clock className="w-4 h-4" />
        <span className="font-mono">Waktu habis</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className={`w-4 h-4 ${isUrgent ? "text-amber-400" : "text-primary"}`} />
          <span className={`text-base font-mono tabular-nums font-bold ${isUrgent ? "text-amber-400" : "text-foreground"}`}>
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
  const configs: Record<string, { label: string; variant: any; icon: any; cls?: string }> = {
    WAITING: { label: "Menunggu SMS", variant: "secondary", icon: Loader2 },
    RECEIVED: { label: "SMS Diterima", variant: "default", icon: CheckCircle2 },
    CANCELLED: { label: "Dibatalkan", variant: "destructive", icon: XCircle },
    EXPIRED: { label: "Kadaluarsa", variant: "outline", icon: AlertCircle },
  };
  const cfg = configs[status] || configs.WAITING;
  const Icon = cfg.icon;
  return (
    <Badge variant={cfg.variant} className="flex items-center gap-1 text-xs shrink-0">
      <Icon className={`w-3 h-3 ${status === "WAITING" ? "animate-spin" : ""}`} />
      {cfg.label}
    </Badge>
  );
}

const SERVICE_META: Record<number, { label: string; color: string; bg: string }> = {
  725: { label: "Grab", color: "text-green-400", bg: "bg-green-500/20 border-green-500/30" },
  1002: { label: "OVO", color: "text-purple-400", bg: "bg-purple-500/20 border-purple-500/30" },
};

function OrderCard({ order, onStatusUpdate }: { order: any; onStatusUpdate: (id: string, updated: any) => void }) {
  const { toast } = useToast();
  const [showDebug, setShowDebug] = useState(false);

  useQuery({
    queryKey: ["/api/order", order.id, "status"],
    refetchInterval: order.status === "WAITING" ? 4000 : order.status === "RECEIVED" ? 6000 : false,
    enabled: order.status !== "CANCELLED" && order.status !== "EXPIRED",
    queryFn: async () => {
      const res = await fetch(`/api/order/${order.id}/status`);
      const data = await res.json();
      const prevSmsCount = order.sms?.length || 0;
      onStatusUpdate(order.id, data);
      if (data.sms?.length > prevSmsCount) {
        toast({
          title: "SMS Diterima!",
          description: `Kode OTP: ${data.sms[data.sms.length - 1]?.code}`,
        });
      }
      return data;
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", `/api/order/${order.id}`),
    onSuccess: () => {
      onStatusUpdate(order.id, { ...order, status: "CANCELLED" });
      toast({ title: "Order dibatalkan", description: "Saldo akan dikembalikan otomatis." });
    },
    onError: (err: any) => {
      toast({ title: "Gagal membatalkan", description: err.message, variant: "destructive" });
    },
  });

  const isActive = order.status !== "CANCELLED" && order.status !== "EXPIRED";
  const phone = formatPhone(order.phone || "");

  return (
    <Card className="border-card-border bg-card">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(order.service_ids || [725, 1002]).map((sid: number) => {
                const meta = SERVICE_META[sid];
                return meta ? (
                  <span
                    key={sid}
                    className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full border ${meta.bg} ${meta.color}`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                    {meta.label}
                  </span>
                ) : null;
              })}
              <span className="text-xs text-muted-foreground">Multi-Service</span>
            </div>
            <div className="flex items-center gap-2" data-testid={`text-phone-${order.id}`}>
              <Phone className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="font-mono text-base font-bold tracking-wide">{phone}</span>
              <button
                onClick={() => { copyToClipboard(phone); }}
                className="text-muted-foreground"
                title="Copy nomor"
                data-testid={`button-copy-phone-${order.id}`}
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>
          <StatusBadge status={order.status} />
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {isActive && <Timer expiresAt={order.expires_at} status={order.status} />}

        {order.sms && order.sms.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground uppercase tracking-wider">
              <MessageSquare className="w-3 h-3" />
              <span>SMS Masuk ({order.sms.length})</span>
            </div>
            <div className="flex flex-col gap-2">
              {order.sms.map((msg: any, i: number) => (
                <div
                  key={i}
                  className="rounded-md bg-accent/50 border border-card-border p-3"
                  data-testid={`sms-message-${order.id}-${i}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs text-muted-foreground">Kode OTP</span>
                    <button
                      onClick={() => copyToClipboard(msg.code)}
                      className="text-muted-foreground"
                      title="Copy kode"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                  <div
                    className="font-mono text-2xl font-bold text-primary tracking-[0.25em] cursor-pointer select-all"
                    data-testid={`otp-code-${order.id}-${i}`}
                    onClick={() => copyToClipboard(msg.code)}
                  >
                    {msg.code}
                  </div>
                  {msg.text && msg.text !== `OTP Code: ${msg.code}` && (
                    <div className="text-xs text-muted-foreground mt-1.5 break-words">{msg.text}</div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {(!order.sms || order.sms.length === 0) && order.status === "WAITING" && (
          <div className="flex items-center gap-3 rounded-md bg-accent/30 border border-card-border p-3">
            <div className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce"
                  style={{ animationDelay: `${i * 0.15}s` }}
                />
              ))}
            </div>
            <span className="text-sm text-muted-foreground">Menunggu SMS dari Grab & OVO...</span>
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
                data-testid={`button-cancel-${order.id}`}
              >
                {cancelMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 mr-1.5" />
                )}
                Batalkan
              </Button>
            )}
            {!order.can_cancel && order.status === "RECEIVED" && (
              <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                Masih bisa terima SMS sampai timer habis
              </span>
            )}
            {!order.can_cancel && order.status === "WAITING" && (
              <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                Tidak bisa dibatalkan
              </span>
            )}
          </div>
          <span className="text-xs text-muted-foreground font-mono">#{order.id}</span>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Home() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [orders, setOrders] = useState<any[]>([]);

  const { data: balanceData, isLoading: balanceLoading, refetch: refetchBalance } = useQuery({
    queryKey: ["/api/balance"],
    refetchInterval: 30000,
    queryFn: async () => {
      const res = await fetch("/api/balance");
      return res.json();
    },
  });

  const { data: servicesData } = useQuery({
    queryKey: ["/api/services"],
    queryFn: async () => {
      const res = await fetch("/api/services");
      return res.json();
    },
  });

  const grabService = servicesData?.data?.find((s: any) => s.id === 725);
  const ovoService = servicesData?.data?.find((s: any) => s.id === 1002);

  const updateOrder = (id: string, updated: any) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, ...updated } : o)));
  };

  const buyMutation = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/order", { service_ids: [725, 1002] }),
    onSuccess: (data: any) => {
      if (data.error) {
        toast({
          title: "Gagal membeli OTP",
          description: data.error,
          variant: "destructive",
        });
        return;
      }
      setOrders((prev) => [data, ...prev]);
      queryClient.invalidateQueries({ queryKey: ["/api/balance"] });
      toast({
        title: "Order berhasil!",
        description: `Nomor ${formatPhone(data.phone)} siap digunakan untuk Grab & OVO`,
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

  const balance = balanceData?.balance;
  const formattedBalance = balanceData?.formatted;
  const bonusBalance = balanceData?.bonus_balance;
  const userName = balanceData?.user?.name;
  const hasError = balanceData?.error && !balanceData?.user;

  const activeOrders = orders.filter((o) => o.status !== "CANCELLED" && o.status !== "EXPIRED");
  const finishedOrders = orders.filter((o) => o.status === "CANCELLED" || o.status === "EXPIRED");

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
              className="text-xs text-muted-foreground flex items-center gap-1"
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
                  ) : balance !== null && balance !== undefined ? (
                    <span className="text-xl font-bold tabular-nums" data-testid="text-balance">
                      Rp {balance.toLocaleString("id-ID")}
                    </span>
                  ) : (
                    <span className="text-base text-destructive">Gagal memuat</span>
                  )}
                  {bonusBalance && (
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
              <a
                href="https://fastbit.tech/deposit"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="link-topup"
              >
                <Button variant="outline" size="sm" className="w-full gap-2">
                  <ExternalLink className="w-3.5 h-3.5" />
                  Topup Saldo
                </Button>
              </a>
            </CardContent>
          </Card>

          <Card className="border-card-border bg-card">
            <CardContent className="pt-5 pb-5">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  <span className="text-xs text-muted-foreground uppercase tracking-wider">Beli OTP Multi-Service</span>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-2 bg-green-500/10 border border-green-500/20 rounded-full px-3 py-1">
                      {grabService?.icon && (
                        <img src={grabService.icon} alt="Grab" className="w-4 h-4 rounded-full object-cover" />
                      )}
                      <span className="text-xs font-medium text-green-400">Grab</span>
                    </div>
                    <span className="text-muted-foreground text-xs">+</span>
                    <div className="flex items-center gap-2 bg-purple-500/10 border border-purple-500/20 rounded-full px-3 py-1">
                      {ovoService?.icon && (
                        <img src={ovoService.icon} alt="OVO" className="w-4 h-4 rounded-full object-cover" />
                      )}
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

        {hasError && (
          <div className="flex items-start gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3">
            <AlertCircle className="w-4 h-4 text-destructive shrink-0 mt-0.5" />
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-destructive">Tidak dapat memuat data</span>
              <span className="text-xs text-muted-foreground">
                Periksa koneksi atau validitas API key Anda.
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-muted-foreground" />
            <h2 className="font-semibold text-sm">Order Aktif</h2>
            {activeOrders.length > 0 && (
              <Badge variant="secondary" className="text-xs">{activeOrders.length}</Badge>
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
                    Klik "Beli OTP Sekarang" untuk mendapatkan nomor virtual Grab & OVO secara bersamaan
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
                <OrderCard
                  key={order.id}
                  order={order}
                  onStatusUpdate={updateOrder}
                />
              ))}
            </div>
          )}
        </div>

        {finishedOrders.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-muted-foreground" />
              <h2 className="font-semibold text-sm text-muted-foreground">Riwayat</h2>
              <Badge variant="outline" className="text-xs">{finishedOrders.length}</Badge>
            </div>
            <div className="flex flex-col gap-2">
              {finishedOrders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  onStatusUpdate={updateOrder}
                />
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
              <div key={label} className="flex flex-col gap-1 p-3 rounded-md bg-card border border-card-border">
                <Icon className="w-3.5 h-3.5 text-muted-foreground mb-0.5" />
                <span className="text-xs font-medium">{value}</span>
                <span className="text-xs text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
