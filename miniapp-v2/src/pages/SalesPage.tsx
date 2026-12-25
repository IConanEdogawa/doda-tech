import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { lockBodyScroll } from "../bodyLock";
import { ActionSheet } from "../components/ActionSheet";
import { CartSheet } from "../components/CartSheet";
import { MonthPill, PageHead } from "../components/PageHead";
import { ReceiptSheet } from "../components/ReceiptSheet";
import { SearchBar } from "../components/SearchBar";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { idText, isRec, num, recs, showToast, str, type Rec } from "../components/SheetForm";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { formatDate, messageOf, usd, won } from "../format";
import { matchesQuery, type StockItem } from "../goods/api-types";
import { ExportView } from "../sales/ExportView";
import { balanceText, balanceTone, clearSaleDraft, loadSaleDraft, type SaleDraft } from "../sales/saleDraft";
import { ShopView } from "../sales/ShopView";
import { useSession } from "../session";
import "../sales.css";

type SalesTab = "overview" | "customers" | "export" | "returns" | "shop";

const SALES_TITLE: Record<SalesTab, string> = {
  overview: "Sotuvlar",
  customers: "Mijozlar",
  export: "Eksport hisobi",
  returns: "Qaytarish",
  shop: "Do‘kon",
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

function formatDateDot(iso: string): string {
  if (iso.length >= 10 && iso[4] === "-" && iso[7] === "-") {
    return iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(0, 4);
  }
  return iso;
}

export function SalesPage() {
  const session = useSession();
  const navigate = useNavigate();
  const { featureId } = useParams();
  const tabs = useMemo(() => {
    const owner = session.role === "admin" || session.role === "business";
    const items: { id: SalesTab; label: string }[] = [];
    if (owner || session.rights.includes("sales_read") || session.rights.includes("sales_manage")) {
      items.push({ id: "overview", label: "Sotuvlar" }, { id: "customers", label: "Mijozlar" });
    }
    if (owner || session.rights.includes("sales_read")) {
      items.push({ id: "export", label: "Eksport" }, { id: "returns", label: "Qaytarish" });
    }
    if (owner || session.role === "manager" || session.rights.includes("shop_read") || session.rights.includes("shop_manage")) {
      items.push({ id: "shop", label: "Do‘kon" });
    }
    return items;
  }, [session]);
  const fromUrl = featureId && tabs.some((tab) => tab.id === featureId) ? (featureId as SalesTab) : null;
  const [chosen, setActive] = useState<SalesTab>(() => fromUrl ?? tabs[0]?.id ?? "overview");
  const active: SalesTab = fromUrl ?? (tabs.some((tab) => tab.id === chosen) ? chosen : tabs[0]?.id ?? "overview");
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    const view =
      active === "overview" || active === "customers" || active === "export"
        ? "export_sales"
        : active === "returns"
          ? "sale_returns"
          : "shop";
    void api<unknown>("view", { view })
      .then((value) => {
        if (!cancelled) setData(value);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(messageOf(loadError));
      });
    return () => {
      cancelled = true;
    };
  }, [active, reload]);

  if (tabs.length === 0) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  const owner = session.role === "admin" || session.role === "business";
  const canManage = owner || session.rights.includes("sales_manage");

  return (
    <section className="section">
      <PageHead title={SALES_TITLE[active]} back right={<MonthPill />} />
      <SegmentedTabs
        tabs={tabs}
        active={active}
        onSelect={(id) => {
          setActive(id as SalesTab);
          navigate("/savdo/" + id, { replace: true });
        }}
      />
      {error ? (
        <ErrorState message={error} onRetry={() => setReload((value) => value + 1)} />
      ) : data === null ? (
        <LoadingState />
      ) : active === "overview" ? (
        <SalesOverview
          data={data}
          navigate={navigate}
          canManage={canManage}
          showCost={owner || session.rights.includes("sales_read")}
          onRefresh={() => setReload((v) => v + 1)}
        />
      ) : active === "customers" ? (
        <CustomersView data={data} navigate={navigate} canManage={canManage} onRefresh={() => setReload((v) => v + 1)} />
      ) : active === "export" ? (
        <ExportView data={data} canManage={canManage} />
      ) : active === "returns" ? (
        <ReturnsView data={data} />
      ) : (
        <ShopView data={data} role={session.role} rights={session.rights} />
      )}
    </section>
  );
}

type FeedEntry = {
  key: string;
  kind: "sale" | "payment";
  id: number;
  customer: string;
  customerId: string;
  dt: string;
  amount: number;
  balance: number;
};

function SalesOverview({
  data,
  navigate,
  canManage,
  showCost,
  onRefresh,
}: {
  data: unknown;
  navigate: (to: string) => void;
  canManage: boolean;
  showCost: boolean;
  onRefresh: () => void;
}) {
  const record = isRec(data) ? data : {};
  const customers = recs(record.customers);
  const batches = recs(record.batches);
  const stock = (Array.isArray(record.stock) ? record.stock : []) as StockItem[];
  const lastFx = typeof record.last_fx_rate === "string" && record.last_fx_rate.trim() ? record.last_fx_rate.trim() : "1450";
  const manage = canManage && record.can_manage !== false;
  const today = todayIso();

  const [saleOpen, setSaleOpen] = useState(false);
  const [draftToOpen, setDraftToOpen] = useState<SaleDraft | null>(null);
  const [draft, setDraft] = useState<SaleDraft | null>(() => loadSaleDraft());
  const [receiptBatch, setReceiptBatch] = useState<number | null>(null);
  const [payOpen, setPayOpen] = useState(false);

  const summary = useMemo(() => {
    const todayBatches = batches.filter((b) => str(b.dt).slice(0, 10) === today);
    const todaySalesCents = todayBatches.reduce((sum, b) => sum + num(b.total), 0);
    let todayPaidCents = 0;
    let totalDebt = 0;
    let totalAdvance = 0;
    for (const c of customers) {
      const bal = num(c.balance);
      if (bal > 0) totalDebt += bal;
      if (bal < 0) totalAdvance += -bal;
      for (const p of recs(c.payments)) {
        if (str(p.dt).slice(0, 10) === today) todayPaidCents += num(p.amount);
      }
    }
    return {
      todaySalesCents,
      todayCount: todayBatches.length,
      todayPaidCents,
      totalDebt,
      totalAdvance,
    };
  }, [batches, customers, today]);

  const feed = useMemo<FeedEntry[]>(() => {
    const out: FeedEntry[] = [];
    const idByName = new Map<string, string>();
    for (const c of customers) idByName.set(str(c.name), idText(c.id));
    for (const b of batches) {
      out.push({
        key: "b-" + idText(b.id),
        kind: "sale",
        id: num(b.id),
        customer: str(b.name) || "Mijoz",
        customerId: idText(b.customer) || idByName.get(str(b.name)) || "",
        dt: str(b.dt),
        amount: num(b.total),
        balance: num(b.balance),
      });
    }
    for (const c of customers) {
      const cname = str(c.name) || "Mijoz";
      const cid = idText(c.id);
      for (const p of recs(c.payments)) {
        const gid = num(p.group ?? p.id);
        out.push({
          key: "p-" + cid + "-" + gid + "-" + str(p.dt) + "-" + num(p.amount),
          kind: "payment",
          id: gid,
          customer: cname,
          customerId: cid,
          dt: str(p.dt),
          amount: num(p.amount),
          balance: 0,
        });
      }
    }
    out.sort((a, b) => b.dt.localeCompare(a.dt) || b.id - a.id);
    return out.slice(0, 8);
  }, [batches, customers]);

  const draftCount = draft ? Object.values(draft.items).reduce((s, x) => s + (x?.qty || 0), 0) : 0;

  return (
    <div className="sales-hub-grid">
      <div className="sales-hero">
        <span className="sales-hero-sub">Bugungi sotuv · {formatDateDot(today)}</span>
        <strong className="sales-hero-value">{usd(summary.todaySalesCents)}</strong>
        <span className="sales-hero-pill">{summary.todayCount} ta sotuv</span>
        <svg className="sales-hero-wave" viewBox="0 0 240 120" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="dodaSalesWave" x2="0" y2="1">
              <stop stopColor="#4799ff" stopOpacity=".65" />
              <stop offset="1" stopColor="#2877ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M0 90L25 76 42 80 73 48 95 62 120 37 143 44 168 15 195 33 240 5V120H0Z" fill="url(#dodaSalesWave)" />
          <path d="M0 90L25 76 42 80 73 48 95 62 120 37 143 44 168 15 195 33 240 5" stroke="#74baff" strokeWidth="3" fill="none" />
        </svg>
      </div>

      {manage ? (
        <Button
          onClick={() => {
            setDraftToOpen(null);
            setSaleOpen(true);
          }}
        >
          + Yangi sotuv
        </Button>
      ) : null}

      {manage && draft && draftCount > 0 ? (
        <div className="card sales-draft-card">
          <div className="sale-wizard-row">
            <div>
              <strong>Saqlangan qoralama</strong>
              <span className="row-sub">
                {draft.customer || "Mijoz tanlanmagan"} · {draftCount} dona
              </span>
            </div>
            <span className="sales-pill">Qoralama</span>
          </div>
          <div className="sale-wizard-actions-row">
            <Button
              size="s"
              onClick={() => {
                setDraftToOpen(draft);
                setSaleOpen(true);
              }}
            >
              Qoralamani ochish
            </Button>
            <Button
              variant="tinted"
              size="s"
              onClick={() => {
                clearSaleDraft();
                setDraft(null);
              }}
            >
              O‘chirish
            </Button>
          </div>
        </div>
      ) : null}

      <div className="card sales-card">
        <strong>Hisob-kitob</strong>
        <div className="sales-kv-row">
          <span>Bugun olindi</span>
          <strong>{usd(summary.todayPaidCents)}</strong>
        </div>
        <div className="sales-kv-row">
          <span>Mijozlar qarzi</span>
          <strong>{usd(summary.totalDebt)}</strong>
        </div>
        <div className="sales-kv-row">
          <span>Avanslar</span>
          <strong>{usd(summary.totalAdvance)}</strong>
        </div>
        {manage && customers.length > 0 ? (
          <Button variant="tinted" onClick={() => setPayOpen(true)}>
            Pul qabul qilish
          </Button>
        ) : null}
      </div>

      <div className="card sales-card">
        <div className="sale-wizard-row">
          <strong>Oxirgi amallar</strong>
          <Button variant="tinted" size="s" onClick={() => navigate("/savdo/export")}>
            Barchasi →
          </Button>
        </div>
        {feed.length === 0 ? (
          <span className="row-sub">Hozircha amallar yo‘q.</span>
        ) : (
          feed.map((entry) => (
            <button
              key={entry.key}
              type="button"
              className="sales-entry-btn"
              onClick={() => {
                if (entry.kind === "sale") {
                  setReceiptBatch(entry.id);
                } else {
                  navigate(
                    "/savdo/mijoz/" +
                      encodeURIComponent(entry.customer) +
                      (entry.customerId ? "?id=" + encodeURIComponent(entry.customerId) : ""),
                  );
                }
              }}
            >
              <span className="sales-avatar">{entry.customer.slice(0, 1).toUpperCase()}</span>
              <span className="sales-entry-main">
                <strong>{entry.customer}</strong>
                <span>
                  {entry.kind === "sale" ? "Sotuv #" + entry.id : "To‘lov"} · {formatDate(entry.dt)}
                </span>
              </span>
              <span className="sales-entry-right">
                <strong>{usd(entry.amount)}</strong>
                {entry.kind === "payment" ? (
                  <span className="sales-pill sales-pill--green">Pul olindi</span>
                ) : entry.balance <= 0 ? (
                  <span className="sales-pill sales-pill--green">Yopilgan</span>
                ) : (
                  <span className="sales-pill sales-pill--amber">Qarz {usd(entry.balance)}</span>
                )}
              </span>
            </button>
          ))
        )}
      </div>

      <CartSheet
        open={saleOpen}
        stock={stock}
        showCost={showCost}
        initialDraft={draftToOpen}
        onClose={() => {
          setSaleOpen(false);
          setDraftToOpen(null);
          setDraft(loadSaleDraft());
        }}
        onSuccess={() => {
          setSaleOpen(false);
          setDraftToOpen(null);
          setDraft(loadSaleDraft());
          onRefresh();
        }}
      />

      {receiptBatch !== null ? (
        <ReceiptSheet target={{ batch: receiptBatch }} onClose={() => setReceiptBatch(null)} />
      ) : null}

      {payOpen ? (
        <QuickPaySheet
          customers={customers}
          lastFx={lastFx}
          onClose={() => setPayOpen(false)}
          onDone={() => {
            setPayOpen(false);
            onRefresh();
          }}
        />
      ) : null}
    </div>
  );
}

function QuickPaySheet({
  customers,
  lastFx,
  onClose,
  onDone,
}: {
  customers: Rec[];
  lastFx: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [customerId, setCustomerId] = useState(() => idText(customers[0]?.id));
  const [currency, setCurrency] = useState<"USD" | "KRW">("USD");
  const [amount, setAmount] = useState("");
  const [fxRate, setFxRate] = useState(lastFx || "1450");
  const [date, setDate] = useState(todayIso);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reqId] = useState(() => newRequestId());

  useEffect(() => lockBodyScroll(), []);

  const selected = customers.find((c) => idText(c.id) === customerId) ?? customers[0];
  const oldBal = num(selected?.balance);
  const fxNum = Number(fxRate.replace(",", "."));
  const amtNum = Number(amount.replace(",", "."));
  const usdCents =
    !Number.isFinite(amtNum) || amtNum <= 0
      ? 0
      : currency === "USD"
        ? Math.round(amtNum * 100)
        : fxNum > 0
          ? Math.round((amtNum / fxNum) * 100)
          : 0;
  const krwVal =
    !Number.isFinite(amtNum) || amtNum <= 0
      ? 0
      : currency === "KRW"
        ? Math.round(amtNum)
        : fxNum > 0
          ? Math.round(amtNum * fxNum)
          : 0;

  const submit = async () => {
    if (!customerId) {
      setError("Mijozni tanlang.");
      return;
    }
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setError("To‘lov summasini kiriting.");
      return;
    }
    if (!Number.isFinite(fxNum) || fxNum <= 0) {
      setError("Valyuta kursini kiriting.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runAction(
        "customer_debt_pay",
        [customerId, amount.trim().replace(",", "."), currency, fxRate.trim().replace(",", "."), date || todayIso(), ""],
        reqId,
      );
      showToast("✓ To‘lov saqlandi");
      onDone();
    } catch (err: unknown) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="sheet-root">
      <div className="sheet-backdrop" onClick={() => !busy && onClose()} />
      <div className="sheet sale-wizard-sheet" role="dialog" aria-modal="true" aria-label="Pul qabul qilish" onClick={(e) => e.stopPropagation()}>
        <div className="sale-wizard-head">
          <h2>Pul qabul qilish</h2>
          <Button variant="tinted" size="s" disabled={busy} onClick={onClose}>Yopish</Button>
        </div>
        {error ? <p className="sheet-error">{error}</p> : null}
        <label className="sale-wizard-field">
          Mijoz
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.map((c) => (
              <option key={idText(c.id)} value={idText(c.id)}>
                {str(c.name)} ({balanceText(num(c.balance))})
              </option>
            ))}
          </select>
        </label>
        <div className="sales-kv-row">
          <span>Joriy hisob</span>
          <strong>{balanceText(oldBal)}</strong>
        </div>
        <div className="sale-chip-row">
          <button type="button" className={currency === "USD" ? "sale-chip is-active" : "sale-chip"} onClick={() => setCurrency("USD")}>
            USD ($)
          </button>
          <button type="button" className={currency === "KRW" ? "sale-chip is-active" : "sale-chip"} onClick={() => setCurrency("KRW")}>
            KRW (₩)
          </button>
        </div>
        <label className="sale-wizard-field">
          To‘lov · {currency}
          <input type="number" inputMode="decimal" step="any" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="sale-wizard-field">
          Dollar kursi · 1 USD necha won?
          <input type="number" inputMode="decimal" step="any" min="0" value={fxRate} onChange={(e) => setFxRate(e.target.value)} />
        </label>
        <label className="sale-wizard-field">
          Sana
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        {usdCents > 0 ? (
          <div className="sales-kv-row">
            <span>{currency === "USD" ? "Won hisobida" : "USD hisobida"}</span>
            <strong>{currency === "USD" ? won(krwVal) : usd(usdCents)}</strong>
          </div>
        ) : null}
        <div className="sales-kv-row is-total">
          <span>Keyin</span>
          <strong>{balanceText(oldBal - usdCents)}</strong>
        </div>
        <Button disabled={busy} onClick={() => void submit()}>
          {busy ? "Saqlanmoqda…" : "To‘lovni saqlash"}
        </Button>
      </div>
    </div>,
    document.body,
  );
}

function CustomersView({
  data,
  navigate,
  canManage,
  onRefresh,
}: {
  data: unknown;
  navigate: (to: string) => void;
  canManage: boolean;
  onRefresh: () => void;
}) {
  const record = isRec(data) ? data : {};
  const customers = Array.isArray(data) ? recs(data) : recs(record.customers);
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const wantsPay = params.get("open") === "pay";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totalDebt = customers.reduce((sum, customer) => sum + Math.max(0, num(customer.balance)), 0);
  const totalAdvance = customers.reduce((sum, customer) => sum + Math.max(0, -num(customer.balance)), 0);
  const manage = canManage && record.can_manage !== false;
  useEffect(() => {
    if (params.get("open") === "sale") setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const openForm = () => {
    setError(null);
    setOpen(true);
  };
  const submit = async (raw: string) => {
    const name = raw.trim();
    if (!name) {
      setError("Mijoz ismini kiriting.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runAction("customer_add", [name], newRequestId());
      setOpen(false);
      showToast("✓ Mijoz qo‘shildi");
      onRefresh();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="card sales-card">
        <div className="sales-kv-row">
          <span>Mijozlar qarzi</span>
          <strong>{usd(totalDebt)}</strong>
        </div>
        <div className="sales-kv-row">
          <span>Avanslar</span>
          <strong>{usd(totalAdvance)}</strong>
        </div>
      </div>
      <SearchBar value={query} onChange={setQuery} placeholder="Mijoz ismini izlang…" />
      {wantsPay ? <p className="note">To‘lov kiritish uchun mijozni tanlang.</p> : null}
      {manage ? <Button onClick={openForm}>+ Yangi mijoz</Button> : null}
      {customers.length === 0 ? <EmptyState title="Hozircha mijozlar yo‘q." /> : null}
      <ul className="list sales-list">
        {customers
          .filter((customer) => matchesQuery(str(customer.name), query))
          .map((customer, index) => {
            const name = str(customer.name) || "Mijoz";
            const balance = num(customer.balance);
            const id = idText(customer.id);
            return (
              <li key={id || name || String(index)}>
                <button
                  type="button"
                  className="row-card"
                  onClick={() =>
                    navigate("/savdo/mijoz/" + encodeURIComponent(name) + (id ? "?id=" + encodeURIComponent(id) : ""))
                  }
                >
                  <span className="sales-avatar">{name.slice(0, 1).toUpperCase()}</span>
                  <span className="row-body">
                    <span className="row-title">{name}</span>
                    {customer.spent != null ? (
                      <span className="row-sub">
                        Jami: {usd(num(customer.spent))} · To‘langan: {usd(num(customer.paid))}
                      </span>
                    ) : null}
                  </span>
                  <span className={"sales-pill sales-pill--" + balanceTone(balance)}>{balanceText(balance)}</span>
                  <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </li>
            );
          })}
      </ul>
      {open ? (
        <ActionSheet
          open={open}
          title="Yangi mijoz"
          submitLabel="Qo‘shish"
          fields={[{ name: "name", label: "Mijoz ismi" }]}
          busy={busy}
          error={error}
          onClose={() => setOpen(false)}
          onSubmit={(values) => {
            void submit(values.name ?? "");
          }}
        />
      ) : null}
    </>
  );
}

function ReturnsView({ data }: { data: unknown }) {
  const returns = recs(data);
  const [action, setAction] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const open = (item: Rec) => {
    setRequestId(newRequestId());
    setError(null);
    setAction(item);
  };
  const submit = async (values: Record<string, string>) => {
    if (!action) return;
    setBusy(true);
    setError(null);
    try {
      await runAction("sale_return_safe", [action.sale, values.qty, values.date, values.reason], requestId);
      setAction(null);
      showToast("✓ Saqlandi");
      window.location.reload();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {returns.length === 0 ? (
        <EmptyState />
      ) : (
        <ul className="list sales-list">
          {returns.map((item, index) => (
            <li key={idText(item.id) || String(index)} className="card sales-card">
              <strong>{str(item.model) || "Sotuv"}</strong>
              <span className="row-sub">
                {str(item.customer) ? str(item.customer) + " · " : ""}#{idText(item.batch)} · {num(item.qty)} dona · {usd(num(item.price))}
              </span>
              {item.safe === true && num(item.max_return) > 0 ? (
                <Button variant="tinted" onClick={() => open(item)}>Omborga qaytarish</Button>
              ) : (
                <span className="row-sub">Murakkab hisob — qaytarish yopiq.</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <ActionSheet
        open={action !== null}
        title="Sotuvni qaytarish"
        submitLabel="Qaytarish"
        hint="Bu amalni qaytarib bo‘lmaydi."
        fields={[
          { name: "qty", label: "Soni (maks. " + num(action?.max_return) + ")", type: "number", value: num(action?.max_return) || 1 },
          { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
          { name: "reason", label: "Sabab" },
        ]}
        busy={busy}
        error={error}
        onClose={() => setAction(null)}
        onSubmit={(values) => void submit(values)}
      />
    </>
  );
}
