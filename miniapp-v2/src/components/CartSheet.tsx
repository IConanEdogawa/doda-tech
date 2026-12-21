import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { action as runAction, api, newRequestId } from "../api";
import { lockBodyScroll } from "../bodyLock";
import { messageOf, usd, won } from "../format";
import { companyName, paramsOf, type StockItem } from "../goods/api-types";
import { DeviceIconBadge, Glyph } from "./Glyph";
import { SearchBar } from "./SearchBar";
import { ReceiptSheet } from "./ReceiptSheet";
import { Button } from "./ui";

type CustomerOption = {
  id: number;
  name: string;
  balance: number;
};

type CartEntry = {
  lot: StockItem;
  qty: number;
  unitPriceUsd: string;
};

type Step = "customer" | "items" | "confirm";

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function unitCostKrw(item: StockItem): number {
  if (typeof item.unit_cost === "number" && Number.isFinite(item.unit_cost) && item.unit_cost > 0) {
    return item.unit_cost;
  }
  if (typeof item.cost === "number" && Number.isFinite(item.cost)) {
    const divisor = item.qty && item.qty > 0 ? item.qty : Math.max(1, item.available);
    return Math.round(item.cost / divisor);
  }
  return 0;
}

export function CartSheet({
  open,
  stock,
  showCost,
  onClose,
  onSuccess,
}: {
  open: boolean;
  stock: StockItem[];
  showCost: boolean;
  onClose: () => void;
  onSuccess: (batchId?: number) => void;
}) {
  const [step, setStep] = useState<Step>("customer");
  const [receiptBatch, setReceiptBatch] = useState<number | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<string>("");

  const [itemQuery, setItemQuery] = useState("");
  const [cart, setCart] = useState<Record<number, CartEntry>>({});

  const [fxRate, setFxRate] = useState("1380");
  const [saleDate, setSaleDate] = useState(todayIso);
  const [paymentMode, setPaymentMode] = useState<"full" | "nasiya">("full");
  const [paidCurrency, setPaidCurrency] = useState<"USD" | "KRW">("USD");
  const [paidAmount, setPaidAmount] = useState("");
  const [paidFxRate, setPaidFxRate] = useState("");
  const [cargoAmount, setCargoAmount] = useState("");
  const [cargoCurrency, setCargoCurrency] = useState<"USD" | "KRW">("KRW");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    if (!open) return;
    setStep("customer");
    setError(null);
    setRequestId(newRequestId());
    setSaleDate(todayIso());
    setPaymentMode("full");
    setPaidCurrency("USD");
    setPaidAmount("");
    setPaidFxRate("");
    setCargoAmount("");
    setCargoCurrency("KRW");
    setCart({});
    setSelectedCustomer("");
    setCustomerQuery("");
    setItemQuery("");
    setLoadingCustomers(true);
    let cancelled = false;
    void api<Record<string, unknown>>("view", { view: "export_sales" })
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res?.customers) ? res.customers : [];
        setCustomers(
          list
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
            .map((item) => ({
              id: Number(item.id ?? 0),
              name: String(item.name ?? ""),
              balance: Number(item.balance ?? 0),
            }))
            .filter((c) => c.name),
        );
        if (typeof res?.last_fx_rate === "string" && res.last_fx_rate.trim()) {
          setFxRate(res.last_fx_rate.trim());
        }
      })
      .catch(() => {
        // Fallback: user can still type a customer name directly.
      })
      .finally(() => {
        if (!cancelled) setLoadingCustomers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(q));
  }, [customers, customerQuery]);

  const filteredStock = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    const available = stock.filter((item) => item.available > 0);
    if (!q) return available;
    return available.filter((item) => {
      const text = `${item.model} ${paramsOf(item)} ${companyName(item)} ${item.number}`.toLowerCase();
      return text.includes(q);
    });
  }, [stock, itemQuery]);

  const cartList = useMemo(() => Object.values(cart), [cart]);
  const totalQty = useMemo(() => cartList.reduce((sum, entry) => sum + entry.qty, 0), [cartList]);

  const fxNum = useMemo(() => {
    const n = Number(fxRate);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [fxRate]);

  const totalUsdCents = useMemo(() => {
    return cartList.reduce((sum, entry) => {
      const price = Number(entry.unitPriceUsd);
      if (!Number.isFinite(price) || price <= 0) return sum;
      return sum + Math.round(price * 100) * entry.qty;
    }, 0);
  }, [cartList]);

  const totalCostKrw = useMemo(() => {
    return cartList.reduce((sum, entry) => sum + unitCostKrw(entry.lot) * entry.qty, 0);
  }, [cartList]);

  const totalSalesKrw = fxNum > 0 ? Math.round((totalUsdCents / 100) * fxNum) : 0;
  const cargoPreviewKrw = useMemo(() => {
    const raw = Number(cargoAmount);
    if (!cargoAmount.trim() || !Number.isFinite(raw) || raw <= 0) return 0;
    if (cargoCurrency === "KRW") return Math.round(raw);
    if (fxNum <= 0) return 0;
    return Math.round(raw * fxNum);
  }, [cargoAmount, cargoCurrency, fxNum]);
  const estProfitKrw = totalSalesKrw - totalCostKrw - cargoPreviewKrw;

  const effectivePaidRate = useMemo(() => {
    const custom = Number(paidFxRate);
    if (paidFxRate.trim() && Number.isFinite(custom) && custom > 0) return custom;
    return fxNum;
  }, [paidFxRate, fxNum]);

  const paidPreviewUsdCents = useMemo(() => {
    if (paymentMode === "full") return totalUsdCents;
    const raw = Number(paidAmount);
    if (!paidAmount.trim() || !Number.isFinite(raw) || raw <= 0) return 0;
    if (paidCurrency === "USD") return Math.round(raw * 100);
    if (effectivePaidRate <= 0) return 0;
    return Math.round((raw / effectivePaidRate) * 100);
  }, [paymentMode, totalUsdCents, paidAmount, paidCurrency, effectivePaidRate]);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  if (receiptBatch != null) {
    return <ReceiptSheet target={{ batch: receiptBatch }} onClose={() => { setReceiptBatch(null); onClose(); }} />;
  }
  if (!open) return null;

  const pickCustomer = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSelectedCustomer(trimmed);
    setError(null);
    setStep("items");
  };

  const addOne = (lot: StockItem) => {
    setCart((prev) => {
      const existing = prev[lot.id];
      if (existing) {
        if (existing.qty >= lot.available) return prev;
        return { ...prev, [lot.id]: { ...existing, qty: existing.qty + 1 } };
      }
      const suggestedUsd = fxNum > 0 && unitCostKrw(lot) > 0
        ? String(Math.ceil((unitCostKrw(lot) / fxNum) * 1.05))
        : "";
      return { ...prev, [lot.id]: { lot, qty: 1, unitPriceUsd: suggestedUsd } };
    });
  };

  const setQty = (lotId: number, nextQty: number) => {
    setCart((prev) => {
      const existing = prev[lotId];
      if (!existing) return prev;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[lotId];
        return copy;
      }
      const clamped = Math.min(existing.lot.available, Math.max(1, Math.floor(nextQty)));
      return { ...prev, [lotId]: { ...existing, qty: clamped } };
    });
  };

  const setUnitPrice = (lotId: number, price: string) => {
    setCart((prev) => {
      const existing = prev[lotId];
      if (!existing) return prev;
      return { ...prev, [lotId]: { ...existing, unitPriceUsd: price } };
    });
  };

  const goConfirm = () => {
    if (cartList.length === 0) {
      setError("Kamida bitta mahsulot tanlang.");
      return;
    }
    for (const entry of cartList) {
      const p = Number(entry.unitPriceUsd);
      if (!Number.isFinite(p) || p <= 0) {
        setError(`"${entry.lot.model}" uchun USD sotuv narxini kiriting.`);
        return;
      }
    }
    setError(null);
    setStep("confirm");
  };

  const submitSale = async () => {
    if (!selectedCustomer.trim()) {
      setError("Mijozni tanlang.");
      return;
    }
    if (fxNum <= 0) {
      setError("Dollar kursini (1 $ = ... ₩) to‘g‘ri kiriting.");
      return;
    }
    if (cargoAmount.trim()) {
      const raw = Number(cargoAmount);
      if (!Number.isFinite(raw) || raw < 0) {
        setError("Kargo narxi noto‘g‘ri.");
        return;
      }
    }
    if (paymentMode === "nasiya" && paidAmount.trim()) {
      const raw = Number(paidAmount);
      if (!Number.isFinite(raw) || raw < 0) {
        setError("Olingan summa noto‘g‘ri.");
        return;
      }
      if (paidPreviewUsdCents > totalUsdCents) {
        setError("Olingan summa jami sotuvdan oshib ketdi.");
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const payload = cartList.map((entry) => ({
        lot_id: entry.lot.id,
        qty: entry.qty,
        unit_price_usd: entry.unitPriceUsd.trim(),
      }));
      const saved = await runAction<{ id?: number }>(
        "ombor_cart_sell",
        [
          selectedCustomer.trim(),
          saleDate,
          JSON.stringify(payload),
          fxRate.trim(),
          paymentMode,
          paymentMode === "nasiya" ? paidAmount.trim() : "",
          paidCurrency,
          paidFxRate.trim() || fxRate.trim(),
          cargoAmount.trim(),
          cargoCurrency,
        ],
        requestId,
      );
      const batchId = saved && typeof saved.id === "number" ? saved.id : undefined;
      onSuccess(batchId);
      if (batchId) setReceiptBatch(batchId);
      else onClose();
    } catch (err: unknown) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="sheet-root">
    <div className="sheet-backdrop" onClick={() => !busy && onClose()} />
      <div
        className="sheet cart-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Ombor savatcha"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cart-head">
          <div className="cart-head-left">
            {step !== "customer" ? (
              <button
                type="button"
                className="cart-icon-btn"
                aria-label="Orqaga"
                onClick={() => {
                  setError(null);
                  setStep(step === "confirm" ? "items" : "customer");
                }}
                disabled={busy}
              >
                <Glyph name="ChevronLeft" size={20} />
              </button>
            ) : null}
            <div>
              <h2>
                {step === "customer"
                  ? "1. Mijozni tanlang"
                  : step === "items"
                    ? `2. Savatcha · ${selectedCustomer}`
                    : "3. Sotuvni tasdiqlash"}
              </h2>
              <span className="row-sub">
                {step === "customer"
                  ? "Sotuv kimga ochilishini tanlang"
                  : step === "items"
                    ? "Mahsulotga bosing — savatchaga qo‘shiladi"
                    : `Mijoz: ${selectedCustomer} · ${totalQty} dona`}
              </span>
            </div>
          </div>
          <button type="button" className="cart-icon-btn" aria-label="Yopish" onClick={onClose} disabled={busy}>
            <Glyph name="X" size={20} />
          </button>
        </div>

        <div className="cart-body">
          {step === "customer" ? (
            <div className="cart-step">
              <SearchBar value={customerQuery} onChange={setCustomerQuery} placeholder="Mijoz ismi…" />
              {customerQuery.trim() && !customers.some((c) => c.name.toLowerCase() === customerQuery.trim().toLowerCase()) ? (
                <button
                  type="button"
                  className="row-card cart-cust-row is-new"
                  onClick={() => pickCustomer(customerQuery)}
                >
                  <div className="row-body">
                    <span className="row-title">+ Yangi mijoz: {customerQuery.trim()}</span>
                    <span className="row-sub">Shu nom bilan sotuv ochish</span>
                  </div>
                  <Glyph name="ChevronRight" size={18} />
                </button>
              ) : null}
              {loadingCustomers ? <p className="row-sub">Mijozlar yuklanmoqda…</p> : null}
              <div className="cart-list">
                {filteredCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="row-card cart-cust-row"
                    onClick={() => pickCustomer(c.name)}
                  >
                    <div className="row-body">
                      <span className="row-title">{c.name}</span>
                      <span className="row-sub">
                        {c.balance > 0 ? `Qarz: ${usd(c.balance)}` : "Qarz yo‘q"}
                      </span>
                    </div>
                    <Glyph name="ChevronRight" size={18} />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {step === "items" ? (
            <div className="cart-step">
              <SearchBar value={itemQuery} onChange={setItemQuery} placeholder="Ombordan mahsulot qidirish…" />
              <div className="cart-list">
                {filteredStock.map((lot) => {
                  const inCart = cart[lot.id];
                  const uCost = unitCostKrw(lot);
                  const specs = paramsOf(lot);
                  return (
                    <div
                      key={lot.id}
                      className={inCart ? "row-card cart-item-card is-selected" : "row-card cart-item-card"}
                    >
                      <button
                        type="button"
                        className="cart-item-tap"
                        onClick={() => addOne(lot)}
                      >
                        <DeviceIconBadge type={lot.device_type} />
                        <div className="row-body">
                          <span className="row-title">{lot.model}</span>
                          <span className="row-sub">
                            Qoldiq: {lot.available} dona
                            {showCost && uCost > 0 ? ` · Olingan: ${won(uCost)}` : ""}
                            {specs ? ` · ${specs}` : ""}
                          </span>
                        </div>
                        {inCart ? (
                          <span className="cart-qty-pill">{inCart.qty}</span>
                        ) : (
                          <span className="cart-add-pill">
                            <Glyph name="Plus" size={15} />
                          </span>
                        )}
                      </button>

                      {inCart ? (
                        <div className="cart-item-controls" onClick={(e) => e.stopPropagation()}>
                          <div className="cart-stepper">
                            <button
                              type="button"
                              className="stepper-btn"
                              aria-label="Kamaytirish"
                              onClick={() => setQty(lot.id, inCart.qty - 1)}
                            >
                              <Glyph name="Minus" size={15} />
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={lot.available}
                              className="stepper-input"
                              value={inCart.qty}
                              onChange={(e) => setQty(lot.id, Number(e.target.value))}
                            />
                            <button
                              type="button"
                              className="stepper-btn"
                              aria-label="Oshirish"
                              disabled={inCart.qty >= lot.available}
                              onClick={() => setQty(lot.id, inCart.qty + 1)}
                            >
                              <Glyph name="Plus" size={15} />
                            </button>
                          </div>
                          <label className="cart-price-field">
                            <span>Sotuv ($)</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              min="0"
                              placeholder="USD"
                              value={inCart.unitPriceUsd}
                              onChange={(e) => setUnitPrice(lot.id, e.target.value)}
                            />
                          </label>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {step === "confirm" ? (
            <div className="cart-step">
              <div className="card cart-summary-box">
                {cartList.map((entry) => {
                  const pCents = Math.round((Number(entry.unitPriceUsd) || 0) * 100);
                  return (
                    <div key={entry.lot.id} className="sales-line">
                      <span>
                        {entry.lot.model} × {entry.qty}
                      </span>
                      <strong>{usd(pCents * entry.qty)}</strong>
                    </div>
                  );
                })}
                <div className="cart-divider" />
                <div className="sales-line">
                  <span>Jami sotuv (USD)</span>
                  <strong>{usd(totalUsdCents)}</strong>
                </div>
                {fxNum > 0 ? (
                  <>
                    <div className="sales-line">
                      <span>KRW ekvivalenti (1 $ = {won(fxNum)})</span>
                      <strong>{won(totalSalesKrw)}</strong>
                    </div>
                    {showCost ? (
                      <>
                        <div className="sales-line">
                          <span>Olib kelingan tannarx</span>
                          <span>{won(totalCostKrw)}</span>
                        </div>
                        {cargoPreviewKrw > 0 ? (
                          <div className="sales-line">
                            <span>Kargo</span>
                            <span>{won(cargoPreviewKrw)}</span>
                          </div>
                        ) : null}
                        <div className="sales-line">
                          <span>Taxminiy foyda</span>
                          <strong className={estProfitKrw >= 0 ? "text-green" : "text-danger"}>
                            {estProfitKrw >= 0 ? "+" : ""}
                            {won(estProfitKrw)}
                          </strong>
                        </div>
                      </>
                    ) : null}
                  </>
                ) : null}
              </div>

              <div className="cart-pay-box">
                <span className="field-label">Kargo narxi</span>
                <div className="toggle-pair">
                  <button
                    type="button"
                    className={cargoCurrency === "USD" ? "toggle-pill is-active" : "toggle-pill"}
                    onClick={() => setCargoCurrency("USD")}
                  >
                    USD ($)
                  </button>
                  <button
                    type="button"
                    className={cargoCurrency === "KRW" ? "toggle-pill is-active" : "toggle-pill"}
                    onClick={() => setCargoCurrency("KRW")}
                  >
                    KRW (₩)
                  </button>
                </div>
                <label className="field">
                  <span>Kargo ({cargoCurrency})</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={cargoAmount}
                    onChange={(e) => setCargoAmount(e.target.value)}
                    placeholder={cargoCurrency === "USD" ? "0" : "0 ₩"}
                  />
                </label>
                {cargoCurrency === "USD" ? (
                  <span className="row-sub">USD kargo mijoz to‘lovi kelgandagi kurs bilan KRW ga o‘tkaziladi.</span>
                ) : (
                  <span className="row-sub">KRW kargo foydadan to‘g‘ridan-to‘g‘ri ayiriladi.</span>
                )}
              </div>

              <div className="cart-form-grid">
                <label className="field">
                  <span>Valyuta kursi (1 $ = … ₩)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    value={fxRate}
                    onChange={(e) => setFxRate(e.target.value)}
                    placeholder="1380"
                  />
                </label>
                <label className="field">
                  <span>Sana</span>
                  <input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
                </label>
              </div>

              <div className="cart-pay-box">
                <span className="field-label">To‘lov holati</span>
                <div className="toggle-pair">
                  <button
                    type="button"
                    className={paymentMode === "full" ? "toggle-pill is-active" : "toggle-pill"}
                    onClick={() => setPaymentMode("full")}
                  >
                    To‘liq to‘lov
                  </button>
                  <button
                    type="button"
                    className={paymentMode === "nasiya" ? "toggle-pill is-active" : "toggle-pill"}
                    onClick={() => setPaymentMode("nasiya")}
                  >
                    Nasiya (qarz)
                  </button>
                </div>

                <span className="field-label">To‘lov valyutasi</span>
                <div className="toggle-pair">
                  <button
                    type="button"
                    className={paidCurrency === "USD" ? "toggle-pill is-active" : "toggle-pill"}
                    onClick={() => setPaidCurrency("USD")}
                  >
                    USD ($)
                  </button>
                  <button
                    type="button"
                    className={paidCurrency === "KRW" ? "toggle-pill is-active" : "toggle-pill"}
                    onClick={() => setPaidCurrency("KRW")}
                  >
                    KRW (₩)
                  </button>
                </div>

                {paymentMode === "nasiya" ? (
                  <>
                    <label className="field">
                      <span>
                        Olingan summa ({paidCurrency}) — bo‘sh qoldirsangiz to‘liq nasiya
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={paidAmount}
                        onChange={(e) => setPaidAmount(e.target.value)}
                        placeholder={paidCurrency === "USD" ? "0 (to‘liq nasiya)" : "0 ₩ (to‘liq nasiya)"}
                      />
                    </label>
                    <div className="cart-nasiya-preview">
                      <span>
                        Hozir to‘lanadi: <strong>{usd(paidPreviewUsdCents)}</strong>
                      </span>
                      <span>
                        Nasiyaga qoladi:{" "}
                        <strong>{usd(Math.max(0, totalUsdCents - paidPreviewUsdCents))}</strong>
                      </span>
                    </div>
                  </>
                ) : null}

                {paidCurrency === "KRW" ? (
                  <label className="field">
                    <span>To‘lov kursi (bo‘sh = {fxRate || "—"} ₩)</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={paidFxRate}
                      onChange={(e) => setPaidFxRate(e.target.value)}
                      placeholder={fxRate || "1380"}
                    />
                  </label>
                ) : null}
              </div>
            </div>
          ) : null}

          {error ? <p className="form-error">{error}</p> : null}
        </div>

        {step === "items" ? (
          <div className="cart-foot">
            <div className="cart-foot-meta">
              <strong>{totalQty} dona</strong>
              <span className="row-sub">Jami: {usd(totalUsdCents)}</span>
            </div>
            <Button onClick={goConfirm} disabled={cartList.length === 0}>
              Tasdiqlash ({cartList.length})
            </Button>
          </div>
        ) : null}

        {step === "confirm" ? (
          <div className="cart-foot">
            <Button variant="tinted" onClick={() => setStep("items")} disabled={busy}>
              Orqaga
            </Button>
            <Button onClick={() => void submitSale()} disabled={busy}>
              {busy ? "Saqlanmoqda…" : "Sotuvni ochish"}
            </Button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
