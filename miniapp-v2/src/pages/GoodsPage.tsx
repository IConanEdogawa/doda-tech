import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useNavigate, useParams, useSearchParams, type NavigateFunction } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { featuresFor, type Feature } from "../catalog";
import { AddressLinks } from "../components/AddressLinks";
import { CartSheet } from "../components/CartSheet";
import { DeviceIconBadge, Glyph, type GlyphName } from "../components/Glyph";
import { GoodsCard } from "../components/GoodsCard";
import { MonthPill, PageHead } from "../components/PageHead";
import { SearchBar } from "../components/SearchBar";
import { SegmentedTabs, type GoodsTab } from "../components/SegmentedTabs";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { ActionSheet } from "../components/ActionSheet";
import { formatDate, messageOf, safeWon, won } from "../format";
import {
  GOODS_VIEWS,
  canSeePrices,
  companyName,
  matchesQuery,
  paramsOf,
  searchHaystack,
  type GoodsSection,
  type HistoryItem,
  type OrderItem,
  type PickupItem,
  type StockItem,
} from "../goods/api-types";
import { useSession } from "../session";
import "../goods.css";
import { FeaturePage } from "./FeaturePage";

const SECTION_ORDER: GoodsSection[] = ["pending", "stock", "orders", "history"];
const PAGE_SIZE = 30;
const ALL_COMPANIES = "Barchasi";
const TAB_STORAGE_KEY = "doda-goods-tab";
const COMPANY_STORAGE_KEY = "doda-goods-company";

export function GoodsPage() {
  const session = useSession();
  const { featureId } = useParams();

  const tabs = useMemo<GoodsTab[]>(() => {
    const goods = featuresFor("goods", session);
    return SECTION_ORDER.map((id) => goods.find((feature) => feature.id === id))
      .filter((feature) => {
        if (!feature) return false;
        if (feature.id === "history" && session.role === "operations" && !session.rights.includes("business_all")) return false;
        return true;
      })
      .filter((feature): feature is Feature => Boolean(feature))
      .map((feature) => ({ id: feature.id, label: feature.title }));
  }, [session]);

  const available = useMemo(() => tabs.map((tab) => tab.id), [tabs]);

  if (featureId === "order") return <Navigate to="/tovarlar/orders" replace />;

  if (featureId && (SECTION_ORDER as string[]).includes(featureId)) {
    if (!available.includes(featureId)) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
    return <GoodsSection section={featureId as GoodsSection} tabs={tabs} />;
  }

  if (featureId) return <FeaturePage tab="goods" />;

  return <GoodsRoot available={available} />;
}

/** /tovarlar without a section: pick the remembered one, else pending with cargo, else the first available. */
function GoodsRoot({ available }: { available: string[] }) {
  const [resolved, setResolved] = useState<string | null>(() => {
    const stored = readStored(TAB_STORAGE_KEY);
    return stored && available.includes(stored) ? stored : null;
  });
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (resolved || failure || available.length === 0) return;
    let cancelled = false;
    api<unknown>("view", { view: "pickup" })
      .then((data) => {
        if (cancelled) return;
        const pendingFits = Array.isArray(data) && data.length > 0 && available.includes("pending");
        const fallback = available.find((id) => id !== "pending") ?? null;
        setResolved(pendingFits ? "pending" : fallback);
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailure(messageOf(error));
      });
    return () => {
      cancelled = true;
    };
  }, [resolved, failure, available]);

  if (failure) return <ErrorState message={failure} onRetry={() => setFailure(null)} />;
  if (!resolved) {
    if (available.length === 0) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
    return <LoadingState />;
  }
  // Keep the URL explicit so the bottom tab (Xarid vs Ombor) matches the shown section.
  return <Navigate to={`/tovarlar/${resolved}`} replace />;
}

function GoodsSection({ section, tabs }: { section: GoodsSection; tabs: GoodsTab[] }) {
  const session = useSession();
  const navigate = useNavigate();
  const prices = canSeePrices(session);
  const owner = session.role === "admin" || session.role === "business";
  // Prototype split: "Xarid" tab shows purchases, "Ombor" tab shows stock / qabul / tarix.
  const sectionTabs = tabs.filter((tab) => (section === "orders" ? tab.id === "orders" : tab.id !== "orders"));
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [company, setCompany] = useState<string>(() => readStored(COMPANY_STORAGE_KEY) ?? ALL_COMPANIES);
  const [data, setData] = useState<unknown[] | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  // Sale started from a customer page or "Yangi sotuv": open the warehouse sale (customer preset if given).
  const sellRequested = searchParams.get("sell") === "1";
  const presetCustomer = sellRequested ? (searchParams.get("customer") ?? "").trim() : "";
  const canSell = owner || session.rights.includes("sales_manage");
  useEffect(() => {
    if (section === "stock" && sellRequested && canSell && data && data.length > 0) setCartOpen(true);
  }, [section, sellRequested, canSell, data]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    setQuery("");
    setVisibleCount(PAGE_SIZE);
    api<unknown>("view", { view: GOODS_VIEWS[section] })
      .then((response) => {
        if (cancelled) return;
        setData(Array.isArray(response) ? response : []);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          if (section === "history" && typeof loadError === "object" && loadError !== null && "status" in loadError && (loadError as { status?: number }).status === 403) {
            setError("Bu bo‘limga ruxsat yo‘q.");
          } else {
            setError(messageOf(loadError));
          }
        }
      });
    return () => {
      cancelled = true;
    };
  }, [section, reload]);

  useEffect(() => {
    const onReload = () => setReload((value) => value + 1);
    window.addEventListener("doda-reload", onReload);
    return () => window.removeEventListener("doda-reload", onReload);
  }, []);

  const companies = useMemo(() => {
    const names = new Set<string>();
    for (const item of data ?? []) {
      const name = companyName(item as Record<string, unknown>);
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "uz"));
  }, [data]);

  const activeCompany = company !== ALL_COMPANIES && !companies.includes(company) ? ALL_COMPANIES : company;

  const filtered = useMemo(
    () =>
      (data ?? []).filter((item) => {
        const record = item as Record<string, unknown>;
        if (activeCompany !== ALL_COMPANIES && companyName(record) !== activeCompany) return false;
        return matchesQuery(searchHaystack(section, item), query);
      }),
    [data, section, query, activeCompany],
  );

  const stockGroups = useMemo(
    () => (section === "stock" ? groupByModel(filtered as StockItem[]) : []),
    [section, filtered],
  );

  const shownCount = visibleCount;
  const totalCount = section === "stock" ? stockGroups.length : filtered.length;

  const selectTab = (id: string) => {
    writeStored(TAB_STORAGE_KEY, id);
    navigate(`/tovarlar/${id}`, { replace: true });
  };

  const selectCompany = (name: string) => {
    setCompany(name);
    writeStored(COMPANY_STORAGE_KEY, name);
  };

  return (
    <section className="section">
      <PageHead
        title={SECTION_TITLE[section]}
        back={section === "pending" || section === "history" ? true : undefined}
        right={<MonthPill />}
      />
      <GoodsSummary section={section} items={filtered} loaded={data !== null} prices={prices} companiesLink={owner && section === "orders"} navigate={navigate} />
      {section === "stock" && canSell && data && data.length > 0 ? (
        <div className="ombor-sell-bar">
          <Button onClick={() => setCartOpen(true)}>
            <Glyph name="ShoppingCart" size={18} />
            Sotish (savatcha)
          </Button>
        </div>
      ) : null}
      {sectionTabs.length > 1 ? <SegmentedTabs tabs={sectionTabs} active={section} onSelect={selectTab} /> : null}
      <div className="goods-tools">
        <SearchBar value={query} onChange={setQuery} placeholder="Model, buyurtma raqami, kompaniya…" />
        <div className="chips goods-companies">
          {[ALL_COMPANIES, ...companies].map((name) => (
            <button
              key={name}
              type="button"
              className={name === activeCompany ? "chip chip-toggle is-active" : "chip chip-toggle"}
              onClick={() => selectCompany(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      {error === "Bu bo‘limga ruxsat yo‘q." ? (
        <EmptyState title={error} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setReload((value) => value + 1)} />
      ) : data === null ? (
        <LoadingState />
      ) : data.length === 0 ? (
        <EmptyState />
      ) : filtered.length === 0 ? (
        <EmptyState title="Hech narsa topilmadi" />
      ) : (
        <>
          {section === "stock" ? (
            <StockGroups groups={stockGroups.slice(0, shownCount)} prices={prices} />
          ) : (
            <ul className="list goods-list">
              {filtered.slice(0, shownCount).map((item) => (
                <li key={itemKey(section, item)}>
                  <SectionCard section={section} item={item} prices={prices} navigate={navigate} session={session} />
                </li>
              ))}
            </ul>
          )}
          {totalCount > shownCount ? (
            <div className="goods-more">
              <Button variant="tinted" onClick={() => setVisibleCount((value) => value + PAGE_SIZE)}>
                Yana ko‘rsatish
              </Button>
            </div>
          ) : null}
        </>
      )}
      {section === "stock" && canSell ? (
        <CartSheet
          open={cartOpen}
          presetCustomer={presetCustomer || undefined}
          stock={(data ?? []) as StockItem[]}
          showCost={prices}
          onClose={() => {
            setCartOpen(false);
            if (sellRequested) setSearchParams({}, { replace: true });
          }}
          onSuccess={() => {
            setCartOpen(false);
            if (sellRequested) setSearchParams({}, { replace: true });
            setReload((value) => value + 1);
          }}
        />
      ) : null}
    </section>
  );
}

function SectionCard({
  section,
  item,
  prices,
  navigate,
  session,
}: {
  section: GoodsSection;
  item: unknown;
  prices: boolean;
  navigate: NavigateFunction;
  session: ReturnType<typeof useSession>;
}): ReactNode {
  if (section === "pending") {
    const pickup = item as PickupItem;
    const canPick = session.role === "admin" || session.role === "business" || session.rights.includes("pick");
    if (!canPick) {
      return (
        <GoodsCard
          title={pickup.model}
          subtitle={`${companyName(pickup)} · ${pickup.store} · #${pickup.number}`}
          amount={`Qolgan: ${pickup.remaining} dona`}
        >
          <AddressLinks
            address={pickup.address}
            recipient={pickup.recipient}
            phone={pickup.phone}
            matchedAddress={pickup.matched_address}
            matchedLabel={pickup.matched_label}
            naver={pickup.map_naver}
            kakao={pickup.map_kakao}
          />
        </GoodsCard>
      );
    }
    return <PendingPickupCard pickup={pickup} />;
  }
  if (section === "orders") {
    const order = item as OrderItem;
    return (
      <GoodsCard
        icon={<DeviceIconBadge type={order.device_type} />}
        title={order.model}
        subtitle={`${companyName(order)} · ${formatDate(order.dt)} · #${order.number} · ${order.qty} dona`}
        amount={prices ? safeWon(order.cost) : undefined}
        chips={order.canceled > 0 ? ["Bekor qilingan"] : undefined}
        onClick={() => navigate(`/tovarlar/lot/${order.id}`)}
      />
    );
  }
  const history = item as HistoryItem;
  const canUndo = !history.reversed && (history.can_undo || session.role === "admin" || session.role === "business");
  if (!canUndo) {
    return (
      <GoodsCard
        title={history.model}
        subtitle={`${history.worker} · ${formatDate(history.dt)} · #${history.number}`}
        amount={`${history.qty} dona`}
        chips={history.reversed ? ["Qaytarilgan"] : undefined}
      />
    );
  }
  return <HistoryCard history={history} />;
}

function PendingPickupCard({ pickup }: { pickup: PickupItem }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  const openSheet = () => {
    setRequestId(newRequestId());
    setError(null);
    setOpen(true);
  };

  const submit = async (values: Record<string, string>) => {
    const quantity = Number(values.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError("Soni musbat son bo‘lishi kerak.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runAction("pick", [pickup.id, quantity], requestId);
      setOpen(false);
      showToast("✓ Saqlandi");
      window.dispatchEvent(new Event("doda-reload"));
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <GoodsCard
        title={pickup.model}
        subtitle={`${companyName(pickup)} · ${pickup.store} · #${pickup.number}`}
        amount={`Qolgan: ${pickup.remaining} dona`}
      >
        <AddressLinks
          address={pickup.address}
          recipient={pickup.recipient}
          phone={pickup.phone}
          matchedAddress={pickup.matched_address}
          matchedLabel={pickup.matched_label}
          naver={pickup.map_naver}
          kakao={pickup.map_kakao}
        />
        <div className="goods-actions">
          <Button size="m" onClick={openSheet}>Olindi</Button>
        </div>
      </GoodsCard>
      <ActionSheet
        open={open}
        title="Yukni olindi qilish"
        submitLabel="Olindi"
        fields={[{ name: "quantity", label: "Soni", type: "number", value: pickup.remaining }]}
        busy={busy}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(values) => void submit(values)}
      />
    </>
  );
}

function HistoryCard({ history }: { history: HistoryItem }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  const openSheet = () => {
    setRequestId(newRequestId());
    setError(null);
    setOpen(true);
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await runAction("undo_pick", [history.id], requestId);
      setOpen(false);
      showToast("✓ Saqlandi");
      window.dispatchEvent(new Event("doda-reload"));
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <GoodsCard
        title={history.model}
        subtitle={`${history.worker} · ${formatDate(history.dt)} · #${history.number}`}
        amount={`${history.qty} dona`}
      >
        <div className="goods-actions">
          <Button variant="tinted" size="m" onClick={openSheet}>Olinmagan yuklarga qaytarish</Button>
        </div>
      </GoodsCard>
      <ActionSheet
        open={open}
        title="Qabulni qaytarish"
        submitLabel="Qaytarish"
        hint="Bu qabul olinmagan yuklarga qaytariladi."
        busy={busy}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={() => void submit()}
      />
    </>
  );
}

function showToast(text: string): void {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2400);
}

function StockGroups({ groups, prices }: { groups: [string, StockItem[]][]; prices: boolean }) {
  return (
    <ul className="list goods-list">
      {groups.map(([model, items]) => (
        <li key={model}>
          <StockGroup model={model} items={items} prices={prices} />
        </li>
      ))}
    </ul>
  );
}

function StockGroup({ model, items, prices }: { model: string; items: StockItem[]; prices: boolean }) {
  const [open, setOpen] = useState(false);
  const total = items.reduce((sum, item) => sum + item.available, 0);
  const totalCost = items.reduce((sum, item) => {
    if (typeof item.unit_cost === "number" && Number.isFinite(item.unit_cost) && item.unit_cost > 0) {
      return sum + item.unit_cost * item.available;
    }
    if (typeof item.cost === "number" && Number.isFinite(item.cost)) {
      const div = item.qty && item.qty > 0 ? item.qty : Math.max(1, item.available);
      return sum + Math.round((item.cost / div) * item.available);
    }
    return sum;
  }, 0);
  const canShowCost = prices && items.some((item) => typeof item.cost === "number" && Number.isFinite(item.cost));
  const dtype = items.find((item) => item.device_type && item.device_type !== "other")?.device_type ?? items[0]?.device_type;
  return (
    <GoodsCard
      icon={<DeviceIconBadge type={dtype} />}
      title={model}
      subtitle={`${total} dona`}
      amount={canShowCost ? safeWon(totalCost) : undefined}
      onClick={() => setOpen((value) => !value)}
    >
      {open ? (
        <ul className="goods-detail">
          {items.map((item) => (
            <li key={item.id} className="goods-detail-item">
              <span className="goods-params">{paramsOf(item)}</span>
              <span className="row-sub">
                Omborda: {item.available} dona · {companyName(item)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </GoodsCard>
  );
}

function groupByModel(items: StockItem[]): [string, StockItem[]][] {
  const map = new Map<string, StockItem[]>();
  for (const item of items) {
    const list = map.get(item.model) ?? [];
    list.push(item);
    map.set(item.model, list);
  }
  return [...map.entries()];
}

function itemKey(section: GoodsSection, item: unknown): string {
  const id = (item as { id?: unknown }).id;
  return `${section}-${typeof id === "number" || typeof id === "string" ? id : JSON.stringify(item)}`;
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode) — the choice just won't persist.
  }
}

const SECTION_TITLE: Record<GoodsSection, string> = {
  orders: "Xaridlar",
  stock: "Ombor",
  pending: "Omborga qabul",
  history: "Qabul tarixi",
};

function numOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Navy summary card from the prototype ("Jami xaridlar", ombor qoldig‘i). Computed from the loaded rows only. */
function GoodsSummary({
  section,
  items,
  loaded,
  prices,
  companiesLink,
  navigate,
}: {
  section: GoodsSection;
  items: unknown[];
  loaded: boolean;
  prices: boolean;
  companiesLink: boolean;
  navigate: NavigateFunction;
}) {
  if (!loaded) return null;
  const rows = items as Record<string, unknown>[];
  const companies = new Set(rows.map((row) => companyName(row)).filter(Boolean)).size;
  let label = "";
  let value = "";
  let sub = "";
  let icon: GlyphName = "ShoppingBag";
  if (section === "orders") {
    label = "Jami xaridlar";
    const count = new Set(rows.map((row) => (row.order_id != null ? String(row.order_id) : String(row.id)))).size;
    value = prices ? won(rows.reduce((sum, row) => sum + numOf(row.cost), 0)) : count + " ta";
    sub = (prices ? count + " ta buyurtma" : rows.reduce((sum, row) => sum + numOf(row.qty), 0) + " dona") + (companies ? "   ·   " + companies + " ta kompaniya" : "");
  } else if (section === "stock") {
    label = "Ombordagi qoldiq";
    icon = "Warehouse";
    value = rows.reduce((sum, row) => sum + numOf(row.available), 0) + " dona";
    const models = new Set(rows.map((row) => String(row.model ?? ""))).size;
    const cost = rows.reduce((sum, row) => sum + numOf(row.cost) * numOf(row.available), 0);
    sub = models + " ta model" + (prices && cost > 0 ? "   ·   " + won(cost) : "");
  } else if (section === "pending") {
    label = "Olinmagan yuklar";
    icon = "Truck";
    value = rows.reduce((sum, row) => sum + numOf(row.remaining), 0) + " dona";
    sub = rows.length + " ta qator" + (companies ? "   ·   " + companies + " ta kompaniya" : "");
  } else {
    label = "Qabul qilingan";
    icon = "PackageCheck";
    value = rows.filter((row) => !row.reversed).reduce((sum, row) => sum + numOf(row.qty), 0) + " dona";
    sub = rows.length + " ta yozuv";
  }
  return (
    <div className="navy-card">
      <div className="navy-card-head">
        <span className="navy-card-label">{label}</span>
        <Glyph name={icon} size={22} className="navy-card-ico" />
      </div>
      <strong className="navy-card-value">{value}</strong>
      <div className="navy-card-foot">
        <span className="navy-card-sub">{sub}</span>
        {companiesLink ? (
          <button type="button" className="navy-card-link" onClick={() => navigate("/moliya/companies")}>
            Kompaniyalar<Glyph name="ChevronRight" size={14} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
