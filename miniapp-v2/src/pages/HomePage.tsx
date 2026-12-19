import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { miniApp } from "@tma.js/sdk-react";

import { api } from "../api";
import type { Session } from "../access";
import { featuresFor, visibleTabs } from "../catalog";
import { FeatureIcon } from "../components/Icons";
import { FormSheet } from "../components/FormSheet";
import { EmptyState, LoadingState } from "../components/States";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { idText, isRec, num, recs, str, type Rec } from "../components/SheetForm";
import { Button } from "../components/ui";
import { usd, won } from "../format";
import { useSession } from "../session";
import "../home.css";

const ACTIONS = [
  ["expense", "+ Xarajat", "/moliya/expenses?open=expense"],
  ["pick", "✓ Yuk olindi", "/tovarlar/pending"],
  ["sale", "+ Sotuv", "/savdo/customers?open=sale"],
  ["customer-pay", "+ Mijoz to‘lovi", "/savdo/customers?open=pay"],
  ["card-pay", "Karta to‘lovi", "/moliya/banks?open=pay"],
  ["new-purchase", "+ Yangi xarid", ""],
] as const;

const ALL = "Barchasi";
type Period = "month" | "prev";
type Company = { id: string; name: string };

export function HomePage() {
  const session = useSession();
  const navigate = useNavigate();
  const owner = session.role === "admin" || session.role === "business";
  const staff = session.role === "operations";
  const [attention, setAttention] = useState<{ title: string; to: string }[]>([]);
  const [company, setCompany] = useState(() => readHomeCompany());
  const [companies, setCompanies] = useState<Company[]>([]);
  const [period, setPeriod] = useState<Period>("month");
  const [home, setHome] = useState<Rec | null>(null);
  const [customers, setCustomers] = useState<Rec[] | null>(null);
  const [banks, setBanks] = useState<Rec[] | null>(null);
  const [staffCards, setStaffCards] = useState<{ label: string; value: string; to: string }[] | null>(null);
  const [companyStats, setCompanyStats] = useState<{ purchases: number; orders: number; stock: number; pending: number } | null>(null);
  const [purchaseSheet, setPurchaseSheet] = useState(false);
  const [loading, setLoading] = useState(true);

  const canCustomers = owner || session.rights.includes("sales_read");
  const canBanks = owner || session.rights.includes("banks");
  const canPickup = owner || session.rights.includes("pickup") || session.rights.includes("pick");
  const range = periodRange(period);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const [homeData, staffHome, customerData, bankData, pickup] = await Promise.all([
        owner ? api<unknown>("view", { view: "home", start: range.start, end: range.end }).catch(() => null) : Promise.resolve(null),
        staff ? api<unknown>("view", { view: "staff_home" }).catch(() => null) : Promise.resolve(null),
        canCustomers ? api<unknown>("view", { view: "customers" }).catch(() => null) : Promise.resolve(null),
        canBanks ? api<unknown>("view", { view: "banks" }).catch(() => null) : Promise.resolve(null),
        canPickup ? api<unknown>("view", { view: "pickup" }).catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setHome(isRec(homeData) ? homeData : null);
      const customerList = Array.isArray(customerData) ? recs(customerData) : null;
      const bankList = Array.isArray(bankData) ? recs(bankData) : null;
      setCustomers(customerList);
      setBanks(bankList);
      const source = isRec(homeData) ? homeData.companies : isRec(staffHome) ? staffHome.companies : null;
      setCompanies(recs(source).map((item) => ({ id: idText(item.id), name: str(item.name) })).filter((item) => item.name));

      const notices: { title: string; to: string }[] = [];
      if (customerList) {
        const top = customerList.filter((customer) => num(customer.balance) > 0).sort((a, b) => num(b.balance) - num(a.balance))[0];
        if (top) notices.push({ title: (str(top.name) || "Mijoz") + " · " + usd(num(top.balance)) + " qarz", to: "/savdo/customers" });
      }
      if (bankList) {
        const low = bankList.find((bank) => bank.kind === "credit" && num(bank.limit_krw) > 0 && num(bank.available) / num(bank.limit_krw) < 0.2);
        if (low) notices.push({ title: (str(low.bank) || "Bank") + " · limiti kam qoldi", to: "/moliya/banks" });
      }
      if (Array.isArray(pickup) && pickup.length > 0) notices.push({ title: pickup.length + " ta yuk olinmagan", to: "/tovarlar/pending" });
      setAttention(notices);

      if (staff) {
        const cards = await loadStaffCards(session);
        if (!cancelled) setStaffCards(cards);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, period]);

  const selected = companies.find((item) => item.name === company) ?? null;

  // Company filter: recompute purchases/orders/stock/pending for the chosen company from the list views.
  useEffect(() => {
    if (!selected || !owner) {
      setCompanyStats(null);
      return;
    }
    let cancelled = false;
    void Promise.all([
      api<unknown>("view", { view: "orders" }).catch(() => null),
      api<unknown>("view", { view: "stock" }).catch(() => null),
      api<unknown>("view", { view: "pickup" }).catch(() => null),
    ]).then(([orders, stock, pickup]) => {
      if (cancelled) return;
      const mine = (row: Rec) => idText(row.company) === selected.id || str(row.company_name) === selected.name;
      const orderRows = recs(orders).filter((row) => mine(row) && inRange(str(row.dt), range));
      setCompanyStats({
        purchases: orderRows.reduce((sum, row) => sum + num(row.cost), 0),
        orders: new Set(orderRows.map((row) => idText(row.order_id))).size,
        stock: recs(stock).filter(mine).reduce((sum, row) => sum + num(row.available), 0),
        pending: recs(pickup).filter(mine).reduce((sum, row) => sum + num(row.remaining), 0),
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, period, owner]);

  const items = featuresFor("home", session);
  if (items.length === 0) {
    const next = visibleTabs(session)[0];
    return next ? <Navigate to={next.path} replace /> : <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  }
  const allowed = new Set(items.map((item) => item.id));
  const actions = ACTIONS.filter(([id]) => allowed.has(id));
  const search = items.find((item) => item.id === "search");
  const debt = customers ? customers.reduce((sum, customer) => sum + Math.max(0, num(customer.balance)), 0) : null;
  const cardLimit = banks ? banks.filter((bank) => bank.kind === "credit" && bank.available != null).reduce((sum, bank) => sum + Math.max(0, num(bank.available)), 0) : null;
  const hasCardLimit = banks ? banks.some((bank) => bank.available != null) : false;

  return (
    <>
      {search ? (
        <input
          className="input search-bar"
          readOnly
          aria-label="Qidiruv"
          placeholder="Qidiruv: buyurtma, model, mijoz, karta…"
          onClick={() => navigate("/qidiruv")}
          onKeyDown={(event) => {
            if (event.key === "Enter") navigate("/qidiruv");
          }}
        />
      ) : null}
      {attention.length > 0 ? (
        <section className="section">
          <h2 className="section-title">Diqqat talab qiladi</h2>
          <ul className="list">
            {attention.map((item) => (
              <li key={item.to + item.title}>
                <button type="button" className="row-card" onClick={() => navigate(item.to)}>
                  <span className="row-body"><span className="row-title">{item.title}</span></span>
                  <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {allowed.has("company-filter") && companies.length > 0 ? (
        <div className="chips goods-companies" aria-label="Kompaniya">
          {[ALL, ...companies.map((item) => item.name)].map((name) => (
            <button
              type="button"
              key={name}
              className={name === company || (name === ALL && !selected && company !== ALL) ? "chip chip-toggle is-active" : "chip chip-toggle"}
              onClick={() => {
                setCompany(name);
                writeHomeCompany(name);
              }}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
      {owner ? (
        <SegmentedTabs tabs={[{ id: "month", label: "Shu oy" }, { id: "prev", label: "O‘tgan oy" }]} active={period} onSelect={(id) => setPeriod(id as Period)} />
      ) : null}

      {loading ? <LoadingState /> : owner && home ? (
        <section className="proof">
          <div className="hero">
            <span className="hero-label">{selected ? selected.name + " · " : ""}Davr xaridlari</span>
            <strong className="hero-value">{won(selected ? companyStats?.purchases ?? 0 : num(home.purchases))}</strong>
            <span className="hero-sub">{range.start} — {range.end}</span>
          </div>
          <div className="stat-grid">
            <Stat label="Buyurtmalar" value={String(selected ? companyStats?.orders ?? 0 : num(home.order_count))} onClick={() => navigate("/tovarlar/orders")} />
            <Stat label="Ombor" value={(selected ? companyStats?.stock ?? 0 : num(home.stock)) + " dona"} onClick={() => navigate("/tovarlar/stock")} />
            <Stat label="Olinmagan" value={(selected ? companyStats?.pending ?? 0 : num(home.pending)) + " dona"} onClick={() => navigate("/tovarlar/pending")} />
            <Stat label="Kompaniyalar" value={String(selected ? 1 : companies.length)} onClick={() => navigate("/moliya/companies")} />
          </div>
        </section>
      ) : staff ? (
        <section className="proof">
          <div className="hero">
            <span className="hero-label">Xodim</span>
            <strong className="hero-value hero-text">{session.name ?? "Xodim"}</strong>
            <span className="hero-sub">{(session.companies ?? []).map((item) => item.name).join(", ")}</span>
          </div>
          {staffCards && staffCards.length > 0 ? (
            <div className="stat-grid">
              {staffCards.map((card) => <Stat key={card.label} label={card.label} value={card.value} onClick={() => navigate(card.to)} />)}
            </div>
          ) : (
            <p className="note">Sizga ochiq bo‘limlar pastdagi menyuda.</p>
          )}
        </section>
      ) : null}

      {(allowed.has("customer-debt") && debt != null) || (allowed.has("card-limit") && hasCardLimit) ? (
        <div className="stat-grid">
          {allowed.has("customer-debt") && debt != null ? <Stat label="Mijozlar qarzi" value={usd(debt)} onClick={() => navigate("/savdo/customers")} /> : null}
          {allowed.has("card-limit") && hasCardLimit ? <Stat label="Kartalar bo‘sh limiti" value={won(cardLimit ?? 0)} onClick={() => navigate("/moliya/banks")} /> : null}
        </div>
      ) : null}

      {actions.length > 0 ? (
        <section className="section">
          <h2 className="section-title">Tezkor amallar</h2>
          <div className="action-grid">
            {actions.map(([id, label, to]) => (
              <button type="button" className="action-btn" key={id} onClick={() => (id === "new-purchase" ? setPurchaseSheet(true) : navigate(to))}>
                <FeatureIcon id={id} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <FormSheet open={purchaseSheet} title="Yangi xarid" submitLabel="Yopish" onClose={() => setPurchaseSheet(false)} onSubmit={() => setPurchaseSheet(false)}>
        <p>Chek rasmlarini Telegram chatiga yuboring.</p>
        <p className="row-sub">Xarid chek rasmini botga yuboring — buyurtma avtomatik qo‘shiladi.</p>
        <Button
          variant="tinted"
          onClick={() => {
            setPurchaseSheet(false);
            if (miniApp.close.isAvailable()) miniApp.close();
          }}
        >
          Telegramga qaytish
        </Button>
      </FormSheet>
    </>
  );
}

function Stat({ label, value, onClick }: { label: string; value: string; onClick: () => void }) {
  return (
    <button type="button" className="stat stat-link" onClick={onClick}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
    </button>
  );
}

async function loadStaffCards(session: Session): Promise<{ label: string; value: string; to: string }[]> {
  const rights = session.rights;
  const jobs: Promise<{ label: string; value: string; to: string } | null>[] = [];
  const load = (view: string) => api<unknown>("view", { view }).catch(() => null);
  if (rights.includes("pickup")) jobs.push(load("pickup").then((rows) => Array.isArray(rows)
    ? { label: "Olinmagan", value: recs(rows).reduce((sum, row) => sum + num(row.remaining), 0) + " dona", to: "/tovarlar/pending" } : null));
  if (rights.includes("stock")) jobs.push(load("stock").then((rows) => Array.isArray(rows)
    ? { label: "Ombor", value: recs(rows).reduce((sum, row) => sum + num(row.available), 0) + " dona", to: "/tovarlar/stock" } : null));
  if (rights.includes("orders")) jobs.push(load("orders").then((rows) => Array.isArray(rows)
    ? { label: "Xaridlar", value: rows.length + " ta", to: "/tovarlar/orders" } : null));
  if (rights.includes("expenses")) jobs.push(load("expenses").then((rows) => Array.isArray(rows)
    ? { label: "Xarajatlar (ro‘yxat)", value: won(recs(rows).reduce((sum, row) => sum + num(row.amount), 0)), to: "/moliya/expenses" } : null));
  if (rights.includes("banks")) jobs.push(load("banks").then((rows) => Array.isArray(rows)
    ? { label: "Banklar", value: rows.length + " ta", to: "/moliya/banks" } : null));
  return (await Promise.all(jobs)).filter((card): card is { label: string; value: string; to: string } => card !== null);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
function periodRange(period: Period): { start: string; end: string } {
  const now = new Date();
  const start = period === "prev" ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const end = period === "prev" ? new Date(now.getFullYear(), now.getMonth(), 0) : now;
  const fmt = (date: Date) => date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  return { start: fmt(start), end: fmt(end) };
}
function inRange(dt: string, range: { start: string; end: string }): boolean {
  const day = dt.slice(0, 10);
  return !day || (day >= range.start && day <= range.end);
}

function readHomeCompany(): string {
  try {
    return window.localStorage.getItem("doda-goods-company") ?? ALL;
  } catch {
    return ALL;
  }
}

function writeHomeCompany(value: string): void {
  try {
    window.localStorage.setItem("doda-goods-company", value);
  } catch {
    // Storage unavailable — the filter still works for this session.
  }
}
