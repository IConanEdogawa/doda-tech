import { Button, Cell, Section } from "@telegram-apps/telegram-ui";
import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";

import { api } from "../api";
import { visibleTabs } from "../catalog";
import { messageOf, won } from "../format";
import { useSession } from "../session";
import { ErrorState, LoadingState } from "./States";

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
export function ProofCard() {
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
    <Section
      header="API"
      footer={
        <Button mode="plain" size="s" type="button" onClick={() => setReload((value) => value + 1)}>
          Yangilash
        </Button>
      }
    >
      {status.kind === "home" ? <HomeProof data={status.data} /> : null}
      {status.kind === "staff" ? <StaffProof data={status.data} /> : null}
      {status.kind === "shop" ? <ShopProof data={status.data} /> : null}
      {status.kind === "analytics" ? <AnalyticsProof data={status.data} /> : null}
    </Section>
  );
}

function HomeProof({ data }: { data: HomeView }) {
  return (
    <>
      <Cell subhead="Jami xarid" subtitle={`${data.start} — ${data.end}`}>
        {won(data.purchases)}
      </Cell>
      <Cell subhead="Buyurtmalar">{data.order_count} ta buyurtma</Cell>
      <Cell subhead="Ombor">{data.stock}</Cell>
      <Cell subhead="Olinmagan">{data.pending}</Cell>
      <Cell subhead="Kompaniyalar" multiline subtitle={data.companies.map((company) => company.name).join(", ")}>
        {data.companies.length}
      </Cell>
      <Cell multiline subtitle="Tarixiy xaridlar ham kiradi. Refund ayrilmagan.">
        Davr
      </Cell>
    </>
  );
}

function StaffProof({ data }: { data: StaffHome }) {
  const rights = data.rights.map((right) => RIGHT_LABEL[right] ?? right).join(", ");
  return (
    <>
      <Cell subhead="Xodim">{data.name}</Cell>
      <Cell subhead="Kompaniyalar" multiline subtitle={data.companies.map((company) => company.name).join(", ")}>
        {data.companies.length}
      </Cell>
      <Cell subhead="Ruxsatlar" multiline>
        {rights || "Yo‘q"}
      </Cell>
    </>
  );
}

function ShopProof({ data }: { data: ShopView }) {
  return (
    <>
      <Cell subhead="Do‘kon ombori">{data.stock.length}</Cell>
      <Cell subhead="Do‘kon sotuvlari">{data.sales.length}</Cell>
    </>
  );
}

function AnalyticsProof({ data }: { data: AnalyticsView }) {
  return (
    <Cell subhead="Mahsulot qidirish" subtitle={data.prompt ? "So‘rov yuborildi." : undefined}>
      {data.total}
    </Cell>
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
