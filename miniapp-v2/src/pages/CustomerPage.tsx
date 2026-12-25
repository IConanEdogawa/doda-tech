import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useParams, useSearchParams } from "react-router-dom";

import { lockBodyScroll } from "../bodyLock";

import { action as runAction, api, newRequestId } from "../api";
import { DeviceIconBadge, Glyph } from "../components/Glyph";
import { PageHead } from "../components/PageHead";
import { ReceiptButton } from "../components/ReceiptSheet";
import { idText, isRec, num, recs, str, type Rec } from "../components/SheetForm";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { CartSheet } from "../components/CartSheet";
import { formatDate, messageOf, usd, won } from "../format";
import { balanceText } from "../sales/saleDraft";
import { useSession } from "../session";
import "../sales.css";

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const STATUS_LABEL: Record<string, string> = {
  paid: "To‘landi",
  partial: "Qisman",
  unpaid: "Nasiya",
};

export function CustomerPage() {
  const { name = "" } = useParams();
  const session = useSession();
  const owner = session.role === "admin" || session.role === "business";
  const [saleOpen, setSaleOpen] = useState(false);
  const [params] = useSearchParams();
  const customerName = decodeURIComponent(name);
  const [customer, setCustomer] = useState<Rec | null>(null);
  const [lastFxRate, setLastFxRate] = useState("1380");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [payOpen, setPayOpen] = useState(false);
  const [payCurrency, setPayCurrency] = useState<"USD" | "KRW">("USD");
  const [payAmount, setPayAmount] = useState("");
  const [payFxRate, setPayFxRate] = useState("1380");
  const [payDate, setPayDate] = useState(todayIso);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const [statement, setStatement] = useState<Rec | null>(null);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!payOpen) return;
    return lockBodyScroll();
  }, [payOpen]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api<unknown>("view", { view: "export_sales" }).then(async (exportSales) => {
      if (cancelled) return;
      const record = isRec(exportSales) ? exportSales : {};
      if (typeof record.last_fx_rate === "string" && record.last_fx_rate.trim()) {
        setLastFxRate(record.last_fx_rate.trim());
      }
      const wanted = customerName.trim().toLocaleLowerCase();
      const queryId = params.get("id");
      const list = recs(record.customers);
      const found = (queryId ? list.find((item) => idText(item.id) === queryId) : undefined)
        ?? list.find((item) => str(item.name).trim().toLocaleLowerCase() === wanted)
        ?? null;
      const id = found ? idText(found.id) : queryId && /^\d+$/.test(queryId) ? queryId : findCustomerId(record, customerName);
      setCustomer(found ?? (id ? { name: customerName } : null));
      setCustomerId(id);
      if (id) {
        try {
          const check = await api<unknown>("customer_check", { customer: Number(id) });
          if (!cancelled) {
            setStatement(isRec(check) ? check : null);
            setStatementError(null);
          }
        } catch (checkError: unknown) {
          if (!cancelled) setStatementError(messageOf(checkError));
        }
      } else if (!cancelled) {
        setStatementError("Mijoz aniqlanmadi.");
      }
      if (!cancelled) setLoading(false);
    }).catch((loadError: unknown) => {
      if (!cancelled) {
        setError(messageOf(loadError));
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [customerName, params, reload]);

  const openPay = () => {
    setRequestId(newRequestId());
    setActionError(null);
    setPayCurrency("USD");
    setPayAmount("");
    setPayFxRate(lastFxRate || "1380");
    setPayDate(todayIso());
    setPayOpen(true);
  };

  const fxNum = useMemo(() => {
    const n = Number(payFxRate);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [payFxRate]);

  const convertedUsdCents = useMemo(() => {
    const raw = Number(payAmount);
    if (!payAmount.trim() || !Number.isFinite(raw) || raw <= 0) return 0;
    if (payCurrency === "USD") return Math.round(raw * 100);
    if (fxNum <= 0) return 0;
    return Math.round((raw / fxNum) * 100);
  }, [payAmount, payCurrency, fxNum]);

  const convertedKrw = useMemo(() => {
    const raw = Number(payAmount);
    if (!payAmount.trim() || !Number.isFinite(raw) || raw <= 0) return 0;
    if (payCurrency === "KRW") return Math.round(raw);
    if (fxNum <= 0) return 0;
    return Math.round(raw * fxNum);
  }, [payAmount, payCurrency, fxNum]);

  const submitPay = async () => {
    if (customerId == null) {
      setActionError("Mijoz aniqlanmadi. Sahifani yangilab ko‘ring.");
      return;
    }
    if (!payAmount.trim() || Number(payAmount) <= 0) {
      setActionError("To‘lov summasini kiriting.");
      return;
    }
    if (fxNum <= 0) {
      setActionError("Valyuta kursini (1 $ = … ₩) kiriting.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await runAction(
        "customer_debt_pay",
        [customerId, payAmount.trim(), payCurrency, payFxRate.trim(), payDate || todayIso(), ""],
        requestId,
      );
      setPayOpen(false);
      setReload((value) => value + 1);
    } catch (payError: unknown) {
      setActionError(messageOf(payError));
    } finally {
      setBusy(false);
    }
  };

  const head = <PageHead title={customer ? str(customer.name) || customerName : customerName || "Mijoz"} back="/savdo/customers" />;

  if (loading) return <section className="section">{head}<LoadingState /></section>;
  if (error) return <section className="section">{head}<ErrorState message={error} onRetry={() => setReload((value) => value + 1)} /></section>;
  if (!customer) return <section className="section">{head}<EmptyState title="Mijoz topilmadi." /></section>;
  const balance = customer.balance != null ? num(customer.balance) : statement ? num(statement.closing) : 0;
  const goods = recs(customer.goods);
  const payments = recs(customer.payments);
  // Display only: newest sale first. FIFO repayment order on the server is unchanged.
  const newestFirst = (a: Rec, b: Rec) => str(b.dt).localeCompare(str(a.dt)) || num(b.sale_id ?? b.sale ?? b.id) - num(a.sale_id ?? a.sale ?? a.id);
  const fifoItems = [...recs(customer.fifo_items)].sort(newestFirst);
  const goodsSorted = [...recs(customer.goods)].sort(newestFirst);

  return (
    <section className="section">
      {head}
      <div className="sales-hero">
        <span className="sales-hero-sub">Joriy hisob</span>
        <strong className="sales-hero-value">{balanceText(balance)}</strong>
        <span className="sales-hero-pill">{goods.length + payments.length} ta amal</span>
      </div>
      <div className="card sales-card">
        {customer.spent != null ? <span className="row-sub">Jami berilgan: {usd(num(customer.spent))} · To‘langan: {usd(num(customer.paid))}</span> : null}
        <div className="goods-actions">
          <Button onClick={() => setSaleOpen(true)}>+ Yangi sotuv</Button>
          <Button variant="tinted" onClick={openPay}>Pul qabul qilish</Button>
        </div>
      </div>
      <CartSheet
        open={saleOpen}
        showCost={owner || session.rights.includes("sales_read")}
        presetCustomer={str(customer.name) || customerName}
        onClose={() => setSaleOpen(false)}
        onSuccess={() => {
          setSaleOpen(false);
          setReload((v) => v + 1);
        }}
      />

      {fifoItems.length > 0 ? (
        <div className="card sales-card">
          <div className="fifo-head">
            <strong>Mahsulotlar bo‘yicha qarz (FIFO)</strong>
            <span className="row-sub">To‘lov avval eng eski mahsulotni to‘liq yopadi</span>
          </div>
          <div className="fifo-list">
            {fifoItems.map((item) => {
              const total = num(item.total_usd_cents);
              const paid = num(item.paid_usd_cents);
              const rem = num(item.remaining_usd_cents);
              const status = str(item.status) || "unpaid";
              const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
              return (
                <div key={idText(item.sale_id)} className="fifo-item">
                  <div className="fifo-item-top">
                    <DeviceIconBadge type={str(item.device_type)} size={16} />
                    <div className="row-body">
                      <span className="row-title">{str(item.model)} × {num(item.qty)}</span>
                      <span className="row-sub">
                        {formatDate(item.dt)} · {usd(num(item.unit_price_usd_cents))} / dona
                        {item.fx_rate ? ` · 1$ = ${won(Math.round(num(item.fx_rate)))}` : ""}
                      </span>
                    </div>
                    <span className={`status-pill status-pill--${status}`}>
                      {STATUS_LABEL[status] ?? status}
                    </span>
                  </div>
                  <div className="fifo-bar-track">
                    <div className={`fifo-bar-fill status-fill--${status}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="fifo-item-foot">
                    <span>To‘langan: {usd(paid)} / {usd(total)}</span>
                    <strong>{rem > 0 ? `Qoldiq: ${usd(rem)}` : "Yopilgan"}</strong>
                  </div>
                  <div className="goods-actions">
                    <ReceiptButton target={{ sale: idText(item.sale_id) }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="card sales-card">
        <strong>Hisob-kitob</strong>
        {statementError ? <span className="row-sub">{statementError}</span> : statement ? <Statement data={statement} /> : <span className="row-sub">Ma’lumot yo‘q.</span>}
      </div>

      {goods.length || payments.length ? (
        <details className="card sales-card">
          <summary>Barcha harakatlar</summary>
          {goodsSorted.map((item, index) => (
            <div key={"g" + index} className="sales-line">
              <span>{str(item.model)} · {num(item.qty)} dona · {usd(num(item.total))}</span>
              <span className="row-sub">{formatDate(item.dt)} · {usd(num(item.price))} / dona{str(item.specs) ? " · " + str(item.specs) : ""}</span>
              {item.sale != null && num(item.qty) > 0 ? (
                <div className="goods-actions"><ReceiptButton target={{ sale: idText(item.sale) }} /></div>
              ) : null}
            </div>
          ))}
          {payments.map((item, index) => (
            <div key={"p" + index} className="sales-line">
              <span>
                {formatDate(item.dt)} · −{usd(num(item.amount))}
                {str(item.currency) === "KRW" ? " (KRW)" : ""}
              </span>
              {item.won != null ? <span className="row-sub">{won(num(item.won))}{item.rate ? " · Kurs: " + str(item.rate) : ""}</span> : null}
            </div>
          ))}
        </details>
      ) : null}

      {payOpen ? createPortal(
        <div className="sheet-root">
        <div className="sheet-backdrop" onClick={() => !busy && setPayOpen(false)} />
          <div
            className="sheet pay-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Qarz to‘lovi"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cart-head">
              <div>
                <h2>Pul qabul qilish (FIFO)</h2>
                <span className="row-sub">Joriy hisob: {balanceText(balance)}</span>
              </div>
              <button type="button" className="cart-icon-btn" aria-label="Yopish" onClick={() => setPayOpen(false)} disabled={busy}>
                <Glyph name="X" size={20} />
              </button>
            </div>

            <div className="cart-pay-box">
              <span className="field-label">To‘lov valyutasi</span>
              <div className="toggle-pair">
                <button
                  type="button"
                  className={payCurrency === "USD" ? "toggle-pill is-active" : "toggle-pill"}
                  onClick={() => setPayCurrency("USD")}
                >
                  USD ($)
                </button>
                <button
                  type="button"
                  className={payCurrency === "KRW" ? "toggle-pill is-active" : "toggle-pill"}
                  onClick={() => setPayCurrency("KRW")}
                >
                  KRW (₩)
                </button>
              </div>

              <label className="field">
                <span>Summa ({payCurrency})</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={payCurrency === "USD" ? "Masalan: 250" : "Masalan: 350000"}
                  autoFocus
                />
              </label>

              <div className="cart-form-grid">
                <label className="field">
                  <span>Kurs (1 $ = … ₩)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={payFxRate}
                    onChange={(e) => setPayFxRate(e.target.value)}
                    placeholder="1380"
                  />
                </label>
                <label className="field">
                  <span>Sana</span>
                  <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
                </label>
              </div>

              {convertedUsdCents > 0 ? (
                <div className="cart-nasiya-preview">
                  <span>
                    Hisoblanadi: <strong>{usd(convertedUsdCents)}</strong> ({won(convertedKrw)})
                  </span>
                  <span>
                    Keyin: <strong>{balanceText(balance - convertedUsdCents)}</strong>
                  </span>
                </div>
              ) : null}

              {actionError ? <p className="form-error">{actionError}</p> : null}

              <div className="cart-foot">
                <Button variant="tinted" onClick={() => setPayOpen(false)} disabled={busy}>Bekor</Button>
                <Button onClick={() => void submitPay()} disabled={busy}>
                  {busy ? "Saqlanmoqda…" : "To‘lovni saqlash"}
                </Button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </section>
  );
}

/** customer_check statement: opening, goods[], payments[], closing (USD cents). */
function Statement({ data }: { data: Rec }) {
  const goods = recs(data.goods);
  const payments = recs(data.payments);
  const opening = num(data.opening);
  const closing = num(data.closing);
  return (
    <>
      <span className="row-sub">{formatDate(data.start)} dan {formatDate(data.dt)} gacha</span>
      <div className="sales-line">
        <span>Davr boshidagi qoldiq</span>
        <strong>{opening < 0 ? "Oldindan to‘lov " + usd(-opening) : usd(opening)}</strong>
      </div>
      <div className="sales-block">
        <strong>Berilgan mahsulotlar ({goods.length})</strong>
        {goods.length === 0 ? <span className="row-sub">Bu davrda mahsulot berilmagan.</span> : null}
        {goods.map((item, index) => (
          <div key={index} className="sales-line">
            <span>{str(item.model)} · {num(item.qty)} dona · {usd(num(item.total))}</span>
            <span className="row-sub">{formatDate(item.dt)} · {usd(num(item.price))} / dona{str(item.specs) ? " · " + str(item.specs) : ""}</span>
          </div>
        ))}
      </div>
      <div className="sales-block">
        <strong>To‘lovlar ({payments.length})</strong>
        {payments.length === 0 ? <span className="row-sub">Bu davrda to‘lov yo‘q.</span> : null}
        {payments.map((item, index) => (
          <div key={index} className="sales-line">
            <span>{formatDate(item.dt)} · −{usd(num(item.amount))}</span>
          </div>
        ))}
      </div>
      <div className="sales-line">
        <span>Yakuniy qoldiq</span>
        <strong>{closing > 0 ? "Qarz " + usd(closing) : closing < 0 ? "Oldindan to‘lov " + usd(-closing) : "Hisob-kitob yopiq"}</strong>
      </div>
    </>
  );
}

/** Finds the customer id by name in export_sales: customers[] has {id, name}; batches[] has {customer, name}. */
function findCustomerId(record: Rec, name: string): string | null {
  const wanted = name.trim().toLocaleLowerCase();
  const same = (value: unknown) => typeof value === "string" && value.trim().toLocaleLowerCase() === wanted;
  for (const item of recs(record.customers)) {
    if (same(item.name) && idText(item.id)) return idText(item.id);
  }
  for (const item of recs(record.batches)) {
    if (same(item.name) && idText(item.customer)) return idText(item.customer);
  }
  return null;
}
