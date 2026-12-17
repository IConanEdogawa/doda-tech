import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useNavigate, useParams, type NavigateFunction } from "react-router-dom";

import { api } from "../api";
import { featuresFor, type Feature } from "../catalog";
import { GoodsCard } from "../components/GoodsCard";
import { SearchBar } from "../components/SearchBar";
import { SegmentedTabs, type GoodsTab } from "../components/SegmentedTabs";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { messageOf, won } from "../format";
import {
  GOODS_VIEWS,
  canSeePrices,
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

  return <GoodsRoot available={available} tabs={tabs} />;
}

/** /tovarlar without a section: pick the remembered one, else pending with cargo, else the first available. */
function GoodsRoot({ available, tabs }: { available: string[]; tabs: GoodsTab[] }) {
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
  return <GoodsSection section={resolved as GoodsSection} tabs={tabs} />;
}

function GoodsSection({ section, tabs }: { section: GoodsSection; tabs: GoodsTab[] }) {
  const session = useSession();
  const navigate = useNavigate();
  const prices = canSeePrices(session);
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [company, setCompany] = useState<string>(() => readStored(COMPANY_STORAGE_KEY) ?? ALL_COMPANIES);
  const [data, setData] = useState<unknown[] | null>(null);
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
        if (!cancelled) setError(messageOf(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [section, reload]);

  const companies = useMemo(() => {
    const names = new Set<string>();
    for (const item of data ?? []) {
      const name = (item as { company_name?: unknown }).company_name;
      if (typeof name === "string" && name.trim()) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "uz"));
  }, [data]);

  const activeCompany = company !== ALL_COMPANIES && !companies.includes(company) ? ALL_COMPANIES : company;

  const filtered = useMemo(
    () =>
      (data ?? []).filter((item) => {
        const record = item as { company_name?: unknown };
        if (activeCompany !== ALL_COMPANIES && record.company_name !== activeCompany) return false;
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
      <h2 className="section-title">Tovarlar</h2>
      <SegmentedTabs tabs={tabs} active={section} onSelect={selectTab} />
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
      {error ? (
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
                  <SectionCard section={section} item={item} prices={prices} navigate={navigate} />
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
    </section>
  );
}

function SectionCard({
  section,
  item,
  prices,
  navigate,
}: {
  section: GoodsSection;
  item: unknown;
  prices: boolean;
  navigate: NavigateFunction;
}): ReactNode {
  if (section === "pending") {
    const pickup = item as PickupItem;
    return (
      <GoodsCard
        title={pickup.model}
        subtitle={`${pickup.company_name} · ${pickup.store} · #${pickup.number}`}
        amount={`Qolgan: ${pickup.remaining} dona`}
      />
    );
  }
  if (section === "orders") {
    const order = item as OrderItem;
    return (
      <GoodsCard
        title={order.model}
        subtitle={`${order.company_name} · ${order.dt} · #${order.number} · ${order.qty} dona`}
        amount={prices ? won(order.cost) : undefined}
        chips={order.canceled > 0 ? ["Bekor qilingan"] : undefined}
        onClick={() => navigate(`/tovarlar/lot/${order.id}`)}
      />
    );
  }
  const history = item as HistoryItem;
  return (
    <GoodsCard
      title={history.model}
      subtitle={`${history.worker} · ${history.dt} · #${history.number}`}
      amount={`${history.qty} dona`}
      chips={history.reversed ? ["Qaytarilgan"] : undefined}
    />
  );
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
  const totalCost = items.reduce((sum, item) => sum + item.cost * item.available, 0);
  return (
    <GoodsCard
      title={model}
      subtitle={`${total} dona`}
      amount={prices ? won(totalCost) : undefined}
      onClick={() => setOpen((value) => !value)}
    >
      {open ? (
        <ul className="goods-detail">
          {items.map((item) => (
            <li key={item.id} className="goods-detail-item">
              <span className="goods-params">{paramsOf(item)}</span>
              <span className="row-sub">
                Omborda: {item.available} dona · {item.company_name}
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
