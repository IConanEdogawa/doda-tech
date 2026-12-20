import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { miniApp } from "@tma.js/sdk-react";

import { api } from "../api";
import { ROLE_LABEL, type Session } from "../access";
import { featuresFor, visibleTabs } from "../catalog";
import { FormSheet } from "../components/FormSheet";
import { Glyph, type GlyphName } from "../components/Glyph";
import { HeroArt } from "../components/HeroArt";
import { PageHead } from "../components/PageHead";
import { EmptyState, LoadingState } from "../components/States";
import { idText, isRec, num, recs, str, type Rec } from "../components/SheetForm";
import { Button } from "../components/ui";
import { formatDate, usd, won } from "../format";
import { useSession } from "../session";
import "../home.css";

const ALL = "Barchasi";
type Period = "month" | "prev";
type Company = { id: string; name: string };

const MONTHS = ["YANVAR", "FEVRAL", "MART", "APREL", "MAY", "IYUN", "IYUL", "AVGUST", "SENTABR", "OKTABR", "NOYABR", "DEKABR"];

type Recent = { key: string; icon: GlyphName; tone: string; title: string; sub: string; value?: string; badge?: string; to: string; dt: string };

export function HomePage() {
  const session = useSession();
  const navigate = useNavigate();
  const owner = session.role === "admin" || session.role === "business";
  const staff = session.role === "operations";
  const [attention, setAttention] = useState<{ title: string; to: string; icon: GlyphName; tone: string }[]>([]);
  const [company, setCompany] = useState(() => readHomeCompany());
  const [companies, setCompanies] = useState<Company[]>([]);
  const [period, setPeriod] = useState<Period>("month");
  const [home, setHome] = useState<Rec | null>(null);
  const [profit, setProfit] = useState<number | null>(null);
  const [shopProfit, setShopProfit] = useState<number | null>(null);
  const [customers, setCustomers] = useState<Rec[] | null>(null);
  const [banks, setBanks] = useState<Rec[] | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [staffCards, setStaffCards] = useState<{ label: string; value: string; to: string }[] | null>(null);
  const [companyStats, setCompanyStats] = useState<{ purchases: number; orders: number; stock: number; pending: number } | null>(null);
  const [purchaseSheet, setPurchaseSheet] = useState(false);
  const [loading, setLoading] = useState(true);

  const canCustomers = owner || session.rights.includes("sales_read");
  const canBanks = owner || session.rights.includes("banks");
  const canPickup = owner || session.rights.includes("pickup") || session.rights.includes("pick");
  const canOrders = owner || session.rights.includes("orders") || session.rights.includes("prices");
  const canProfit = owner || session.rights.includes("profit_read");
  const canShop = owner || session.role === "manager" || session.rights.includes("shop_read") || session.rights.includes("shop_manage");
  const range = periodRange(period);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void (async () => {
      const load = (view: string, extra: Record<string, unknown> = {}) => api<unknown>("view", { view, ...extra }).catch(() => null);
      const [homeData, staffHome, customerData, bankData, pickup, profitData, shopData, ordersData, salesData, historyData] = await Promise.all([
        owner ? load("home", { start: range.start, end: range.end }) : Promise.resolve(null),
        staff ? load("staff_home") : Promise.resolve(null),
        canCustomers ? load("customers") : Promise.resolve(null),
        canBanks ? load("banks") : Promise.resolve(null),
        canPickup ? load("pickup") : Promise.resolve(null),
        canProfit ? load("profit", { start: range.start, end: range.end }) : Promise.resolve(null),
        canShop ? load("shop") : Promise.resolve(null),
        canOrders ? load("orders") : Promise.resolve(null),
        canCustomers ? load("sales") : Promise.resolve(null),
        owner || session.rights.includes("pickup") ? load("pickup_history") : Promise.resolve(null),
      ]);
      if (cancelled) return;
      setHome(isRec(homeData) ? homeData : null);
      setProfit(isRec(profitData) && typeof profitData.profit === "number" ? profitData.profit : null);
      setShopProfit(isRec(shopData) && typeof shopData.profit === "number" ? shopData.profit : null);
      const customerList = Array.isArray(customerData) ? recs(customerData) : null;
      const bankList = Array.isArray(bankData) ? recs(bankData) : null;
      setCustomers(customerList);
      setBanks(bankList);
      const source = isRec(homeData) ? homeData.companies : isRec(staffHome) ? staffHome.companies : null;
      setCompanies(recs(source).map((item) => ({ id: idText(item.id), name: str(item.name) })).filter((item) => item.name));

      const notices: { title: string; to: string; icon: GlyphName; tone: string }[] = [];
      if (Array.isArray(pickup) && pickup.length > 0) notices.push({ title: pickup.length + " ta yuk olinmagan", to: "/tovarlar/pending", icon: "Truck", tone: "cream" });
      if (customerList) {
        const top = customerList.filter((customer) => num(customer.balance) > 0).sort((a, b) => num(b.balance) - num(a.balance))[0];
        if (top) notices.push({ title: (str(top.name) || "Mijoz") + " · " + usd(num(top.balance)) + " qarz", to: "/savdo/customers", icon: "CircleDollarSign", tone: "lilac" });
      }
      if (bankList) {
        const low = bankList.find((bank) => bank.kind === "credit" && num(bank.limit_krw) > 0 && num(bank.available) / num(bank.limit_krw) < 0.2);
        if (low) notices.push({ title: (str(low.bank) || "Bank") + " · limiti kam qoldi", to: "/moliya/banks", icon: "CreditCard", tone: "blue" });
      }
      setAttention(notices);

      const items: Recent[] = [];
      if (Array.isArray(pickup)) {
        for (const row of recs(pickup)) {
          items.push({
            key: "p" + idText(row.id),
            icon: "Truck",
            tone: "cream",
            title: str(row.model) || "Yuk",
            sub: [str(row.store), "Qabul kutilmoqda"].filter(Boolean).join("  ·  "),
            badge: "Olish",
            to: "/tovarlar/pending",
            dt: str(row.dt) || "9999",
          });
        }
      }
      if (Array.isArray(ordersData)) {
        for (const row of recs(ordersData)) {
          if (num(row.canceled) > 0) continue;
          items.push({
            key: "o" + idText(row.id),
            icon: "Laptop",
            tone: "blue",
            title: str(row.model) || "Xarid",
            sub: ["Xarid", str(row.store) || str(row.company_name)].filter(Boolean).join("  ·  "),
            value: typeof row.cost === "number" ? won(row.cost) : undefined,
            to: "/tovarlar/lot/" + idText(row.id),
            dt: str(row.dt),
          });
        }
      }
      if (Array.isArray(historyData)) {
        for (const row of recs(historyData)) {
          if (row.reversed === true) continue;
          items.push({
            key: "h" + idText(row.id),
            icon: "PackageCheck",
            tone: "sea",
            title: str(row.model) || "Yuk",
            sub: "Omborga olindi",
            value: "+" + num(row.qty) + " dona",
            to: "/tovarlar/history",
            dt: str(row.dt),
          });
        }
      }
      if (Array.isArray(salesData)) {
        for (const row of recs(salesData)) {
          items.push({
            key: "s" + idText(row.id),
            icon: "PlaneTakeoff",
            tone: "blue",
            title: str(row.model) || "Sotuv",
            sub: ["Eksport", str(row.customer)].filter(Boolean).join("  ·  "),
            value: usd(num(row.usd_cents)),
            to: "/savdo/export",
            dt: str(row.dt),
          });
        }
      }
      if (isRec(shopData)) {
        for (const row of recs(shopData.sales)) {
          items.push({
            key: "d" + idText(row.id),
            icon: "Store",
            tone: "sea",
            title: str(row.model) || "Sotuv",
            sub: "Do‘kon  ·  Sotildi",
            value: row.won != null ? won(num(row.won)) : row.price != null ? usd(num(row.price) * Math.max(1, num(row.qty))) : undefined,
            to: "/savdo/shop",
            dt: str(row.dt),
          });
        }
      }
      items.sort((a, b) => b.dt.localeCompare(a.dt));
      // Pending pickups first, then the newest records.
      const pendingFirst = items.filter((item) => item.badge);
      const rest = items.filter((item) => !item.badge);
      setRecent([...pendingFirst, ...rest].slice(0, 6));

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
  const search = items.find((item) => item.id === "search");
  const debt = customers ? customers.reduce((sum, customer) => sum + Math.max(0, num(customer.balance)), 0) : null;
  const cardRows = banks
    ? banks.flatMap((bank, bankIndex) => {
        if (bank.kind !== "credit") return [];
        const cards = recs(bank.cards);
        if (cards.length === 0) {
          return [{
            key: "bank-" + (idText(bank.id) || String(bankIndex)),
            title: str(bank.bank) || "Bank",
            sub: str(bank.company_name) || str(bank.company),
            limit: num(bank.limit_krw),
            available: num(bank.available),
          }];
        }
        return cards.map((card, cardIndex) => ({
          key: "card-" + (idText(card.id) || `${bankIndex}-${cardIndex}`),
          title: `${str(card.prefix)}•••• ${str(card.suffix)}`.trim() || str(bank.bank) || "Karta",
          sub: [str(card.holder), str(bank.bank), str(bank.company_name) || str(bank.company)].filter(Boolean).join(" · "),
          limit: num(card.limit_krw ?? bank.limit_krw),
          available: num(card.available ?? bank.available),
        }));
      })
    : [];
  const hasCardLimit = cardRows.length > 0;

  const shortcuts: { label: string; icon: GlyphName; tone: string; to: string; show: boolean }[] = [
    { label: "Kartalar", icon: "CreditCard", tone: "blue", to: "/moliya/banks", show: canBanks },
    { label: "Yuk olish", icon: "PackageCheck", tone: "cream", to: "/tovarlar/pending", show: canPickup },
    { label: "Do‘kon", icon: "Store", tone: "sea", to: "/savdo/shop", show: canShop },
    { label: "Sotuvlar", icon: "ChartPie", tone: "lilac", to: "/savdo", show: canCustomers || canShop },
  ];
  const visibleShortcuts = shortcuts.filter((item) => item.show);

  const periodLabel = MONTHS[Number(range.start.slice(5, 7)) - 1] + "  " + range.start.slice(0, 4);
  const showProfit = canProfit && !selected;
  const heroTo = canProfit ? "/koproq/hisobot" : "/tovarlar/orders";
  const initials = (session.name ?? "DODA TECH").split(/\s+/).map((part) => part.charAt(0)).join("").slice(0, 2).toUpperCase() || "DT";

  return (
    <>
      <PageHead
        brand
        title="DODA TECH"
        subtitle={
          allowed.has("company-filter") && (owner || companies.length > 0) ? (
            <button type="button" className="page-subtitle-link" onClick={() => navigate(owner ? "/moliya/companies" : "/koproq")}>
              {selected ? selected.name : "Barcha kompaniyalar"}
              <Glyph name="ChevronRight" size={14} />
            </button>
          ) : (
            ROLE_LABEL[session.role]
          )
        }
        right={
          <button type="button" className="avatar" aria-label="Menyu" onClick={() => navigate("/koproq")}>
            {initials}
          </button>
        }
      />

      {search ? (
        <button type="button" className="search-pill" onClick={() => navigate("/qidiruv")}>
          <Glyph name="ScanText" size={18} />
          <span>Qidiruv: buyurtma, model, mijoz, karta…</span>
        </button>
      ) : null}

      {loading ? <LoadingState /> : owner && home ? (
        <button type="button" className="hero-card" onClick={() => navigate(heroTo)}>
          <div className="hero-card-top">
            <div className="hero-card-main">
              <span className="hero-over">{(selected ? selected.name.toUpperCase() + "  ·  " : "") + periodLabel}</span>
              <strong className="hero-big">
                {showProfit ? (profit == null ? "—" : won(profit)) : won(selected ? companyStats?.purchases ?? 0 : num(home.purchases))}
              </strong>
              <span className="hero-link">
                {showProfit ? "Jami foyda" : "Davr xaridlari"}
                <Glyph name="ArrowUpRight" size={16} />
              </span>
            </div>
            <HeroArt />
          </div>
          <div className="hero-divider" />
          <div className="hero-split">
            {showProfit ? (
              <>
                <span className="hero-split-item">
                  <span className="hero-split-label"><Glyph name="ShoppingBag" size={15} />Davr xaridlari</span>
                  <strong>{won(num(home.purchases))}</strong>
                </span>
                <span className="hero-split-item">
                  <span className="hero-split-label"><Glyph name="Store" size={15} />Do‘kon foydasi</span>
                  <strong>{canShop && shopProfit != null ? won(shopProfit) : "—"}</strong>
                </span>
              </>
            ) : (
              <>
                <span className="hero-split-item">
                  <span className="hero-split-label"><Glyph name="Boxes" size={15} />Ombor</span>
                  <strong>{(selected ? companyStats?.stock ?? 0 : num(home.stock)) + " dona"}</strong>
                </span>
                <span className="hero-split-item">
                  <span className="hero-split-label"><Glyph name="Truck" size={15} />Olinmagan</span>
                  <strong>{(selected ? companyStats?.pending ?? 0 : num(home.pending)) + " dona"}</strong>
                </span>
              </>
            )}
          </div>
        </button>
      ) : staff ? (
        <div className="hero-card">
          <div className="hero-card-top">
            <div className="hero-card-main">
              <span className="hero-over">XODIM</span>
              <strong className="hero-big hero-name">{session.name ?? "Xodim"}</strong>
              <span className="hero-link">{(session.companies ?? []).map((item) => item.name).join(", ") || ROLE_LABEL[session.role]}</span>
            </div>
            <HeroArt />
          </div>
        </div>
      ) : null}

      {!loading && owner ? (
        <div className="kpi-grid">
          <button type="button" className="kpi" onClick={() => navigate("/tovarlar/orders")}>
            <span className="kpi-label">Buyurtmalar</span>
            <strong>{String(selected ? companyStats?.orders ?? 0 : num(home?.order_count))}</strong>
          </button>
          <button type="button" className="kpi" onClick={() => navigate("/tovarlar/stock")}>
            <span className="kpi-label">Ombor</span>
            <strong>{(selected ? companyStats?.stock ?? 0 : num(home?.stock)) + " dona"}</strong>
          </button>
          <button type="button" className="kpi" onClick={() => navigate("/tovarlar/pending")}>
            <span className="kpi-label">Olinmagan</span>
            <strong>{(selected ? companyStats?.pending ?? 0 : num(home?.pending)) + " dona"}</strong>
          </button>
          <button type="button" className="kpi" onClick={() => navigate(owner ? "/moliya/companies" : "/tovarlar/orders")}>
            <span className="kpi-label">Kompaniyalar</span>
            <strong>{String(selected ? 1 : companies.length)}</strong>
          </button>
        </div>
      ) : null}

      {!loading && staff && staffCards && staffCards.length > 0 ? (
        <div className="kpi-grid">
          {staffCards.map((card) => (
            <button type="button" className="kpi" key={card.label} onClick={() => navigate(card.to)}>
              <span className="kpi-label">{card.label}</span>
              <strong>{card.value}</strong>
            </button>
          ))}
        </div>
      ) : null}

      {visibleShortcuts.length > 0 ? (
        <div className="quick-row" style={{ gridTemplateColumns: "repeat(" + visibleShortcuts.length + ", 1fr)" }}>
          {visibleShortcuts.map((item) => (
            <button type="button" className="quick" key={item.label} onClick={() => navigate(item.to)}>
              <span className={"quick-ico tone-" + item.tone}><Glyph name={item.icon} size={24} /></span>
              <span className="quick-label">{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}

      {allowed.has("customer-debt") && debt != null ? (
        <div className="kpi-grid two">
          <button type="button" className="kpi" onClick={() => navigate("/savdo/customers")}>
            <span className="kpi-label">Mijozlar qarzi</span>
            <strong>{usd(debt)}</strong>
          </button>
        </div>
      ) : null}
      {allowed.has("card-limit") && hasCardLimit ? (
        <div className="card-limit-list">
          <div className="block-head"><h2 className="block-title small">Kartalar limiti</h2></div>
          {cardRows.map((card) => (
            <button type="button" className="card card-limit-row" key={card.key} onClick={() => navigate("/moliya/banks")}>
              <span>
                <strong>{card.title}</strong>
                {card.sub ? <span className="row-sub">{card.sub}</span> : null}
              </span>
              <span className="card-limit-nums">
                <span className="row-sub">Limit {won(card.limit)}</span>
                <strong>Bo‘sh {won(card.available)}</strong>
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {owner || staff ? (
        <div className="filter-row">
          <div className="segmented slim" role="tablist" aria-label="Davr">
            {([["month", "Shu oy"], ["prev", "O‘tgan oy"]] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={period === id} className={period === id ? "segment is-active" : "segment"} onClick={() => setPeriod(id)}>
                {label}
              </button>
            ))}
          </div>
        </div>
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

      {attention.length > 0 ? (
        <section className="block">
          <div className="block-head"><h2 className="block-title">Diqqat talab qiladi</h2></div>
          <div className="rows">
            {attention.map((item) => (
              <button type="button" className="row" key={item.to + item.title} onClick={() => navigate(item.to)}>
                <span className={"row-badge tone-" + item.tone}><Glyph name={item.icon} size={20} /></span>
                <span className="row-text"><span className="row-name">{item.title}</span></span>
                <Glyph name="ChevronRight" size={18} className="row-arrow" />
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {!loading && recent.length > 0 ? (
        <section className="block">
          <div className="block-head">
            <h2 className="block-title">So‘nggi amallar</h2>
            {canProfit || owner ? (
              <button type="button" className="block-link" onClick={() => navigate("/koproq/hisobot")}>
                Hisobot<Glyph name="ChevronRight" size={14} />
              </button>
            ) : null}
          </div>
          <div className="rows">
            {recent.map((item) => (
              <button type="button" className="row" key={item.key} onClick={() => navigate(item.to)}>
                <span className={"row-badge tone-" + item.tone}><Glyph name={item.icon} size={20} /></span>
                <span className="row-text">
                  <span className="row-name">{item.title}</span>
                  <span className="row-meta">{item.sub}{item.dt && item.dt !== "9999" ? "  ·  " + formatDate(item.dt) : ""}</span>
                </span>
                {item.badge ? <span className="badge-pill">{item.badge}</span> : item.value ? <span className="row-sum">{item.value}</span> : null}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {allowed.has("new-purchase") ? (
        <button type="button" className="btn-soft" onClick={() => setPurchaseSheet(true)}>Chekdan xarid qo‘shish</button>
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
