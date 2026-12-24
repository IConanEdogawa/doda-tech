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

/** One visible warehouse model: all in-stock lots with the same model name. */
type ModelGroup = {
  key: string;
  model: string;
  lots: StockItem[];
  available: number;
  device_type?: string;
};

type ModelExtra = {
  weightKg: string;
  cargo: string;
  cargoCurrency: "USD" | "KRW";
  fxRate: string;
};

type Step = "items" | "finish";

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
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

function positive(value: string): number {
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function CartSheet({
  open,
  stock,
  showCost,
  presetCustomer,
  onClose,
  onSuccess,
}: {
  open: boolean;
  stock: StockItem[];
  showCost: boolean;
  /** Customer chosen in advance (sale started from the customer page). */
  presetCustomer?: string;
  onClose: () => void;
  onSuccess: (batchId?: number) => void;
}) {
  const [step, setStep] = useState<Step>("items");
  const [receiptBatch, setReceiptBatch] = useState<number | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<string>("");
  const [lastFx, setLastFx] = useState("1380");

  const [itemQuery, setItemQuery] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [extra, setExtra] = useState<Record<string, ModelExtra>>({});

  const [saleDate, setSaleDate] = useState(todayIso);
  const [agreedTotal, setAgreedTotal] = useState("");
  const [paymentMode, setPaymentMode] = useState<"full" | "nasiya">("full");
  const [paidCurrency, setPaidCurrency] = useState<"USD" | "KRW">("USD");
  const [paidAmount, setPaidAmount] = useState("");
  const [paidFxRate, setPaidFxRate] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    if (!open) return;
    setStep("items");
    setError(null);
    setRequestId(newRequestId());
    setSaleDate(todayIso());
    setPaymentMode("full");
    setPaidCurrency("USD");
    setPaidAmount("");
    setPaidFxRate("");
    setAgreedTotal("");
    setCart({});
    setExtra({});
    setSelectedCustomer(presetCustomer ?? "");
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
          setLastFx(res.last_fx_rate.trim());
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
  }, [open, presetCustomer]);

  const groups = useMemo(() => {
    const map = new Map<string, ModelGroup>();
    for (const lot of stock) {
      if (!(lot.available > 0)) continue;
      const key = lot.model;
      const group = map.get(key);
      if (group) {
        group.lots.push(lot);
        group.available += lot.available;
      } else {
        map.set(key, { key, model: lot.model, lots: [lot], available: lot.available, device_type: lot.device_type });
      }
    }
    return [...map.values()];
  }, [stock]);

  const filteredGroups = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) =>
      g.lots.some((item) => (item.model + " " + paramsOf(item) + " " + companyName(item) + " " + item.number).toLowerCase().includes(q)),
    );
  }, [groups, itemQuery]);

  const chosen = useMemo(() => groups.filter((g) => (cart[g.key] ?? 0) > 0), [groups, cart]);
  const totalQty = useMemo(() => chosen.reduce((sum, g) => sum + (cart[g.key] ?? 0), 0), [chosen, cart]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(q));
  }, [customers, customerQuery]);

  const extraOf = (key: string): ModelExtra =>
    extra[key] ?? { weightKg: "", cargo: "", cargoCurrency: "KRW", fxRate: lastFx };

  const agreedCents = Math.round(positive(agreedTotal) * 100);

  const lineCargoKrw = (g: ModelGroup): number => {
    const e = extraOf(g.key);
    const cargo = positive(e.cargo);
    if (!cargo) return 0;
    if (e.cargoCurrency === "KRW") return Math.round(cargo);
    const fx = positive(e.fxRate);
    return fx > 0 ? Math.round(cargo * fx) : 0;
  };

  const totalCostKrw = useMemo(() => {
    return chosen.reduce((sum, g) => {
      let left = cart[g.key] ?? 0;
      let cost = 0;
      for (const lot of g.lots) {
        if (left <= 0) break;
        const take = Math.min(left, lot.available);
        cost += unitCostKrw(lot) * take;
        left -= take;
      }
      return sum + cost;
    }, 0);
  }, [chosen, cart]);

  const salesKrw = chosen.reduce((sum, g) => {
    const qty = cart[g.key] ?? 0;
    const share = totalQty > 0 ? (agreedCents / 100) * (qty / totalQty) : 0;
    return sum + share * positive(extraOf(g.key).fxRate);
  }, 0);
  const cargoKrw = chosen.reduce((sum, g) => sum + lineCargoKrw(g), 0);
  const estProfitKrw = Math.round(salesKrw) - totalCostKrw - cargoKrw;

  const firstFx = chosen.length ? extraOf(chosen[0].key).fxRate : lastFx;
  const effectivePaidRate = useMemo(() => {
    const custom = positive(paidFxRate);
    return custom > 0 ? custom : positive(firstFx);
  }, [paidFxRate, firstFx]);

  const paidPreviewUsdCents = useMemo(() => {
    if (paymentMode === "full") return agreedCents;
    const raw = positive(paidAmount);
    if (!raw) return 0;
    if (paidCurrency === "USD") return Math.round(raw * 100);
    if (effectivePaidRate <= 0) return 0;
    return Math.round((raw / effectivePaidRate) * 100);
  }, [paymentMode, agreedCents, paidAmount, paidCurrency, effectivePaidRate]);

  useEffect(() => {
    if (!open) return;
    return lockBodyScroll();
  }, [open]);

  if (receiptBatch != null) {
    return <ReceiptSheet target={{ batch: receiptBatch }} onClose={() => { setReceiptBatch(null); onClose(); }} />;
  }
  if (!open) return null;

  const addOne = (g: ModelGroup) => {
    setCart((prev) => {
      const current = prev[g.key] ?? 0;
      if (current >= g.available) return prev;
      return { ...prev, [g.key]: current + 1 };
    });
  };

  const setQty = (g: ModelGroup, nextQty: number) => {
    setCart((prev) => {
      if (!Number.isFinite(nextQty) || nextQty <= 0) {
        const copy = { ...prev };
        delete copy[g.key];
        return copy;
      }
      return { ...prev, [g.key]: Math.min(g.available, Math.max(1, Math.floor(nextQty))) };
    });
  };

  const setExtraField = (key: string, patch: Partial<ModelExtra>) => {
    setExtra((prev) => ({ ...prev, [key]: { ...(prev[key] ?? { weightKg: "", cargo: "", cargoCurrency: "KRW", fxRate: lastFx }), ...patch } }));
  };

  const goFinish = () => {
    if (chosen.length === 0) {
      setError("Kamida bitta model tanlang.");
      return;
    }
    setError(null);
    setStep("finish");
  };

  const submitSale = async () => {
    if (!selectedCustomer.trim()) {
      setError("Mijozni tanlang.");
      return;
    }
    for (const g of chosen) {
      const e = extraOf(g.key);
      if (positive(e.fxRate) <= 0) {
        setError('"' + g.model + '" uchun kursni (1 $ = ... ₩) to‘g‘ri kiriting.');
        return;
      }
      if (e.cargo.trim() && !(Number(e.cargo.replace(",", ".")) >= 0)) {
        setError('"' + g.model + '" uchun kargo narxi noto‘g‘ri.');
        return;
      }
      if (e.weightKg.trim() && !(Number(e.weightKg.replace(",", ".")) >= 0)) {
        setError('"' + g.model + '" uchun vazn noto‘g‘ri.');
        return;
      }
    }
    if (agreedCents <= 0) {
      setError("Kelishilgan umumiy summani ($) kiriting.");
      return;
    }
    if (paymentMode === "nasiya" && paidAmount.trim()) {
      const raw = Number(paidAmount);
      if (!Number.isFinite(raw) || raw < 0) {
        setError("Olingan summa noto‘g‘ri.");
        return;
      }
      if (paidPreviewUsdCents > agreedCents) {
        setError("Olingan summa kelishilgan summadan oshib ketdi.");
        return;
      }
    }
    setBusy(true);
    setError(null);
    try {
      const payload = {
        mode: "agreed",
        total_usd: agreedTotal.trim().replace(",", "."),
        items: chosen.map((g) => {
          const e = extraOf(g.key);
          return {
            lots: g.lots.map((lot) => lot.id),
            qty: cart[g.key] ?? 0,
            weight_kg: e.weightKg.trim().replace(",", "."),
            cargo: e.cargo.trim().replace(",", "."),
            cargo_currency: e.cargoCurrency,
            fx_rate: e.fxRate.trim().replace(",", "."),
          };
        }),
      };
      const saved = await runAction<{ id?: number }>(
        "ombor_cart_sell",
        [
          selectedCustomer.trim(),
          saleDate,
          JSON.stringify(payload),
          firstFx.trim(),
          paymentMode,
          paymentMode === "nasiya" ? paidAmount.trim() : "",
          paidCurrency,
          paidFxRate.trim() || firstFx.trim(),
          "",
          "KRW",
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
            {step === "finish" ? (
              <button
                type="button"
                className="cart-icon-btn"
                aria-label="Orqaga"
                onClick={() => {
                  setError(null);
                  setStep("items");
                }}
                disabled={busy}
              >
                <Glyph name="ChevronLeft" size={20} />
              </button>
            ) : null}
            <div>
              <h2>{step === "items" ? "1. Modellarni tanlang" : "2. Mijoz va kelishuv"}</h2>
              <span className="row-sub">
                {step === "items"
                  ? "Modelga bosing — savatchaga qo‘shiladi, sonini belgilang"
                  : totalQty + " dona · " + chosen.length + " model" + (presetCustomer ? " · " + presetCustomer : "")}
              </span>
            </div>
          </div>
          <button type="button" className="cart-icon-btn" aria-label="Yopish" onClick={onClose} disabled={busy}>
            <Glyph name="X" size={20} />
          </button>
        </div>

        <div className="cart-body">
          {step === "items" ? (
            <div className="cart-step">
              <SearchBar value={itemQuery} onChange={setItemQuery} placeholder="Ombordan model qidirish…" />
              <div className="cart-list">
                {filteredGroups.map((g) => {
                  const qty = cart[g.key] ?? 0;
                  const specs = [...new Set(g.lots.map((lot) => paramsOf(lot)).filter(Boolean))].join(" / ");
                  const costs = g.lots.map(unitCostKrw).filter((v) => v > 0);
                  const minCost = costs.length ? Math.min(...costs) : 0;
                  const maxCost = costs.length ? Math.max(...costs) : 0;
                  return (
                    <div key={g.key} className={qty ? "row-card cart-item-card is-selected" : "row-card cart-item-card"}>
                      <button type="button" className="cart-item-tap" onClick={() => addOne(g)}>
                        <DeviceIconBadge type={g.device_type} />
                        <div className="row-body">
                          <span className="row-title">{g.model}</span>
                          <span className="row-sub">
                            {"Qoldiq: " + g.available + " dona"}
                            {showCost && minCost > 0 ? " · Olingan: " + won(minCost) + (minCost !== maxCost ? "–" + won(maxCost) : "") : ""}
                            {specs ? " · " + specs : ""}
                          </span>
                        </div>
                        {qty ? (
                          <span className="cart-qty-pill">{qty}</span>
                        ) : (
                          <span className="cart-add-pill">
                            <Glyph name="Plus" size={15} />
                          </span>
                        )}
                      </button>

                      {qty ? (
                        <div className="cart-item-controls" onClick={(e) => e.stopPropagation()}>
                          <div className="cart-stepper">
                            <button type="button" className="stepper-btn" aria-label="Kamaytirish" onClick={() => setQty(g, qty - 1)}>
                              <Glyph name="Minus" size={15} />
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={g.available}
                              className="stepper-input"
                              value={qty}
                              onChange={(e) => setQty(g, Number(e.target.value))}
                            />
                            <button
                              type="button"
                              className="stepper-btn"
                              aria-label="Oshirish"
                              disabled={qty >= g.available}
                              onClick={() => setQty(g, qty + 1)}
                            >
                              <Glyph name="Plus" size={15} />
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {step === "finish" ? (
            <div className="cart-step">
              <div className="cart-pay-box">
                <span className="field-label">Mijoz</span>
                {presetCustomer ? (
                  <strong>{selectedCustomer}</strong>
                ) : selectedCustomer ? (
                  <div className="sales-line">
                    <strong>{selectedCustomer}</strong>
                    <button type="button" className="cart-icon-btn" aria-label="Mijozni o‘zgartirish" onClick={() => setSelectedCustomer("")}>
                      <Glyph name="X" size={16} />
                    </button>
                  </div>
                ) : (
                  <>
                    <SearchBar value={customerQuery} onChange={setCustomerQuery} placeholder="Mijoz ismi…" />
                    {customerQuery.trim() && !customers.some((c) => c.name.toLowerCase() === customerQuery.trim().toLowerCase()) ? (
                      <button type="button" className="row-card cart-cust-row is-new" onClick={() => setSelectedCustomer(customerQuery.trim())}>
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
                        <button key={c.id} type="button" className="row-card cart-cust-row" onClick={() => setSelectedCustomer(c.name)}>
                          <div className="row-body">
                            <span className="row-title">{c.name}</span>
                            <span className="row-sub">{c.balance > 0 ? "Qarz: " + usd(c.balance) : "Qarz yo‘q"}</span>
                          </div>
                          <Glyph name="ChevronRight" size={18} />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {chosen.map((g) => {
                const e = extraOf(g.key);
                return (
                  <div key={g.key} className="cart-pay-box">
                    <span className="field-label">{g.model + " × " + (cart[g.key] ?? 0)}</span>
                    <div className="cart-form-grid">
                      <label className="field">
                        <span>Vazn (kg)</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={e.weightKg}
                          onChange={(ev) => setExtraField(g.key, { weightKg: ev.target.value })}
                          placeholder="0"
                        />
                      </label>
                      <label className="field">
                        <span>Kurs (1 $ = … ₩)</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          value={e.fxRate}
                          onChange={(ev) => setExtraField(g.key, { fxRate: ev.target.value })}
                          placeholder="1380"
                        />
                      </label>
                    </div>
                    <div className="toggle-pair">
                      <button
                        type="button"
                        className={e.cargoCurrency === "USD" ? "toggle-pill is-active" : "toggle-pill"}
                        onClick={() => setExtraField(g.key, { cargoCurrency: "USD" })}
                      >
                        Kargo USD ($)
                      </button>
                      <button
                        type="button"
                        className={e.cargoCurrency === "KRW" ? "toggle-pill is-active" : "toggle-pill"}
                        onClick={() => setExtraField(g.key, { cargoCurrency: "KRW" })}
                      >
                        Kargo KRW (₩)
                      </button>
                    </div>
                    <label className="field">
                      <span>{"Kargo (" + e.cargoCurrency + ")"}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={e.cargo}
                        onChange={(ev) => setExtraField(g.key, { cargo: ev.target.value })}
                        placeholder="0"
                      />
                    </label>
                  </div>
                );
              })}

              <div className="cart-pay-box">
                <label className="field">
                  <span>Kelishilgan umumiy summa ($)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={agreedTotal}
                    onChange={(e) => setAgreedTotal(e.target.value)}
                    placeholder="Hozir kelishilgan summa"
                  />
                </label>
                <span className="row-sub">Summa modellar orasida soniga qarab bo‘linadi, jami aynan shu summa bo‘ladi.</span>
                <label className="field">
                  <span>Sana</span>
                  <input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
                </label>
              </div>

              <div className="card cart-summary-box">
                <div className="sales-line">
                  <span>Jami sotuv (USD)</span>
                  <strong>{usd(agreedCents)}</strong>
                </div>
                {showCost ? (
                  <>
                    <div className="sales-line">
                      <span>KRW ekvivalenti (modellar kursi bo‘yicha)</span>
                      <strong>{won(Math.round(salesKrw))}</strong>
                    </div>
                    <div className="sales-line">
                      <span>Olib kelingan tannarx</span>
                      <span>{won(totalCostKrw)}</span>
                    </div>
                    {cargoKrw > 0 ? (
                      <div className="sales-line">
                        <span>Kargo</span>
                        <span>{won(cargoKrw)}</span>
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
              </div>

              <div className="cart-pay-box">
                <span className="field-label">To‘lov holati</span>
                <div className="toggle-pair">
                  <button type="button" className={paymentMode === "full" ? "toggle-pill is-active" : "toggle-pill"} onClick={() => setPaymentMode("full")}>
                    To‘liq to‘lov
                  </button>
                  <button type="button" className={paymentMode === "nasiya" ? "toggle-pill is-active" : "toggle-pill"} onClick={() => setPaymentMode("nasiya")}>
                    Nasiya
                  </button>
                </div>
                {paymentMode === "nasiya" ? (
                  <>
                    <div className="toggle-pair">
                      <button type="button" className={paidCurrency === "USD" ? "toggle-pill is-active" : "toggle-pill"} onClick={() => setPaidCurrency("USD")}>
                        USD ($)
                      </button>
                      <button type="button" className={paidCurrency === "KRW" ? "toggle-pill is-active" : "toggle-pill"} onClick={() => setPaidCurrency("KRW")}>
                        KRW (₩)
                      </button>
                    </div>
                    <label className="field">
                      <span>{"Hozir olingan summa (" + paidCurrency + ")"}</span>
                      <input type="number" inputMode="decimal" step="any" min="0" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} placeholder="0" />
                    </label>
                    <div className="cart-nasiya-preview">
                      <span>
                        Hozir to‘lanadi: <strong>{usd(paidPreviewUsdCents)}</strong>
                      </span>
                      <span>
                        Nasiyaga qoladi: <strong>{usd(Math.max(0, agreedCents - paidPreviewUsdCents))}</strong>
                      </span>
                    </div>
                  </>
                ) : null}
                {paidCurrency === "KRW" || paymentMode === "full" ? (
                  <label className="field">
                    <span>{"To‘lov kursi (bo‘sh = " + (firstFx || "—") + " ₩)"}</span>
                    <input type="number" inputMode="decimal" step="any" value={paidFxRate} onChange={(e) => setPaidFxRate(e.target.value)} placeholder={firstFx || "1380"} />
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
              <span className="row-sub">{chosen.length} model</span>
            </div>
            <Button onClick={goFinish} disabled={chosen.length === 0}>
              Davom etish ({chosen.length})
            </Button>
          </div>
        ) : (
          <div className="cart-foot">
            <Button variant="tinted" onClick={() => setStep("items")} disabled={busy}>
              Orqaga
            </Button>
            <Button onClick={() => void submitSale()} disabled={busy}>
              {busy ? "Saqlanmoqda…" : "Sotuvni saqlash"}
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
