import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import { api } from "../api";
import { canSee } from "../access";
import { findFeature, featurePath, visibleTabs, type TabId } from "../catalog";
import { messageOf, won } from "../format";
import { useSession } from "../session";
import { ErrorState, LoadingState } from "./States";
import { Button } from "./ui";

type HomeView = {
  start: string;
  end: string;
  purchases: number;
  order_count: number;
  stock: number;
  pending: number;
  companies: { id: number; name: string }[];
};

type StaffHome = {
  name: string;
  rights: string[];
  companies: { id: number; name: string }[];
};

type ShopView = {
  stock: unknown[];
  sales: unknown[];
};

type AnalyticsView = {
  total: number;
  prompt?: boolean;
  groups: unknown[];
};

const RIGHT_LABEL: Record<string, string> = {
  pickup: "Yuklarni ko‘rish",
  pick: "Yukni olindi qilish",
  stock: "Omborni ko‘rish",
  orders: "Xaridlar tarixini ko‘rish",
  prices: "Xarid narxlarini ko‘rish",
  product_edit: "Model va parametrni tahrirlash",
  order_finance: "Xarid narxi, bekor qilish va refund",
  expenses: "Xarajatlarni ko‘rish",
  expense_add: "O‘z xarajatini kiritish",
  expense_edit: "Xarajatni tahrirlash",
  expense_reimburse: "Xodimga pul qaytarish",
  banks: "Bank qoldiqlarini ko‘rish",
  bank_edit: "Bank va kartalarni qo‘shish / tahrirlash",
  bank_pay: "Bank to‘lovi / pul tashlash",
  analytics: "Mahsulot analitikasi",
  sales_read: "Mijozlar va sotuvlarni ko‘rish",
  sales_manage: "Sotuv, mijoz to‘lovi va tuzatish",
  shop_read: "Do‘kon hisobini ko‘rish",
  shop_manage: "Do‘kon hisobini boshqarish",
  profit_read: "Kompaniya foyda / zararini ko‘rish",
  business_all: "Barcha biznes bo‘limlari",
};

type Status =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "home"; data: HomeView }
  | { kind: "staff"; data: StaffHome }
  | { kind: "shop"; data: ShopView }
  | { kind: "analytics"; data: AnalyticsView };

/** One read-only call that proves the existing API for the signed-in role. */
export function SummaryCards() {
  const session = useSession();
  const { pathname } = useLocation();
  const landing = visibleTabs(session)[0]?.path;
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState<Status>({ kind: "loading" });

  useEffect(() => {
    if (pathname !== landing) return;
    let cancelled = false;
    setStatus({ kind: "loading" });
    loadProof(session.role)
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setStatus({ kind: "error", message: messageOf(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [landing, pathname, reload, session.role]);

  if (pathname !== landing) return null;
  if (status.kind === "loading") return <LoadingState />;
  if (status.kind === "error") return <ErrorState message={status.message} onRetry={() => setReload((value) => value + 1)} />;

  return (
    <section className="proof">
      <div className="proof-head">
        <Button variant="plain" size="s" onClick={() => setReload((value) => value + 1)}>
          Yangilash
        </Button>
      </div>
      {status.kind === "home" ? <HomeProof data={status.data} /> : null}
      {status.kind === "staff" ? <StaffProof data={status.data} /> : null}
      {status.kind === "shop" ? <ShopProof data={status.data} /> : null}
      {status.kind === "analytics" ? <AnalyticsProof data={status.data} /> : null}
    </section>
  );
}

function Stat({ label, value, hint, link }: { label: string; value: ReactNode; hint?: string; link?: [TabId, string] }) {
  const session = useSession();
  const feature = link ? findFeature(link[0], link[1]) : undefined;
  const body = (
    <>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </>
  );
  return feature && canSee(session, feature.audience) ? (
    <Link className="stat stat-link" to={featurePath(feature)}>
      {body}
    </Link>
  ) : (
    <div className="stat">{body}</div>
  );
}

function HomeProof({ data }: { data: HomeView }) {
  return (
    <>
      <div className="hero">
        <span className="hero-label">Jami xarid</span>
        <strong className="hero-value">{won(data.purchases)}</strong>
        <span className="hero-sub">
          {data.start} — {data.end}
        </span>
      </div>
      <div className="stat-grid">
        <Stat label="Buyurtmalar" link={["goods", "orders"]} value={data.order_count} hint="ta buyurtma" />
        <Stat label="Ombor" link={["goods", "stock"]} value={data.stock} />
        <Stat label="Olinmagan" link={["goods", "pending"]} value={data.pending} />
        <Stat label="Kompaniyalar" link={["finance", "companies"]} value={data.companies.length} hint={data.companies.map((company) => company.name).join(", ")} />
      </div>
      <p className="note">Davr: tarixiy xaridlar ham kiradi. Refund ayrilmagan.</p>
    </>
  );
}

function StaffProof({ data }: { data: StaffHome }) {
  return (
    <>
      <div className="hero">
        <span className="hero-label">Xodim</span>
        <strong className="hero-value hero-text">{data.name}</strong>
      </div>
      <div className="stat-grid">
        <Stat label="Kompaniyalar" link={["finance", "companies"]} value={data.companies.length} hint={data.companies.map((company) => company.name).join(", ")} />
        <Stat label="Ruxsatlar" value={data.rights.length} />
      </div>
      <div className="chips" aria-label="Ruxsatlar">
        {data.rights.length === 0 ? <span className="chip chip-muted">Yo‘q</span> : null}
        {data.rights.map((right) => (
          <span className="chip" key={right}>
            {RIGHT_LABEL[right] ?? right}
          </span>
        ))}
      </div>
    </>
  );
}

function ShopProof({ data }: { data: ShopView }) {
  return (
    <div className="stat-grid">
      <Stat label="Do‘kon ombori" value={data.stock.length} />
      <Stat label="Do‘kon sotuvlari" value={data.sales.length} />
    </div>
  );
}

function AnalyticsProof({ data }: { data: AnalyticsView }) {
  return (
    <div className="stat-grid">
      <Stat label="Mahsulot qidirish" value={data.total} hint={data.prompt ? "So‘rov yuborildi." : undefined} />
    </div>
  );
}

async function loadProof(role: string): Promise<Status> {
  if (role === "admin" || role === "business") {
    const data = await api<unknown>("view", { view: "home" });
    if (!isHome(data)) throw new Error("Javob kutilgan ko‘rinishda emas.");
    return { kind: "home", data };
  }
  if (role === "operations") {
    const data = await api<unknown>("view", { view: "staff_home" });
    if (!isStaff(data)) throw new Error("Javob kutilgan ko‘rinishda emas.");
    return { kind: "staff", data };
  }
  if (role === "manager") {
    const data = await api<unknown>("view", { view: "shop" });
    if (!isShop(data)) throw new Error("Javob kutilgan ko‘rinishda emas.");
    return { kind: "shop", data };
  }
  const data = await api<unknown>("analytics", { filters: {} });
  if (!isAnalytics(data)) throw new Error("Javob kutilgan ko‘rinishda emas.");
  return { kind: "analytics", data };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isHome(value: unknown): value is HomeView {
  if (!isRecord(value) || !Array.isArray(value.companies)) return false;
  return (
    typeof value.start === "string" &&
    typeof value.end === "string" &&
    typeof value.purchases === "number" &&
    typeof value.order_count === "number" &&
    typeof value.stock === "number" &&
    typeof value.pending === "number" &&
    value.companies.every((company) => isRecord(company) && typeof company.name === "string")
  );
}

function isStaff(value: unknown): value is StaffHome {
  if (!isRecord(value) || typeof value.name !== "string" || !Array.isArray(value.rights)) return false;
  if (!value.rights.every((right) => typeof right === "string") || !Array.isArray(value.companies)) return false;
  return value.companies.every((company) => isRecord(company) && typeof company.name === "string");
}

function isShop(value: unknown): value is ShopView {
  return isRecord(value) && Array.isArray(value.stock) && Array.isArray(value.sales);
}

function isAnalytics(value: unknown): value is AnalyticsView {
  return isRecord(value) && typeof value.total === "number" && Array.isArray(value.groups);
}
