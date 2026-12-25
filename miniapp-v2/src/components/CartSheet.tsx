import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { action as runAction, api, newRequestId } from "../api";
import { lockBodyScroll } from "../bodyLock";
import { messageOf, usd, won } from "../format";
import { paramsOf, type StockItem } from "../goods/api-types";
import { balanceText, balanceTone, clearSaleDraft, saveSaleDraft, type SaleDraft } from "../sales/saleDraft";
import { DeviceIconBadge, Glyph } from "./Glyph";
import { ReceiptSheet } from "./ReceiptSheet";
import { SearchBar } from "./SearchBar";
import { showToast } from "./SheetForm";
import { Button } from "./ui";
import "../sales.css";

type CustomerOption = {
  id: number;
  name: string;
  balance: number;
};

type ModelGroup = {
  key: string;
  model: string;
  lots: StockItem[];
  available: number;
  device_type?: string;
  specs: string;
  avgCostKrw: number;
};

type Step = "items" | "price" | "quote" | "checkout";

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

function numVal(raw: string): number {
  const n = Number(String(raw).trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmtUsdInput(n: number): string {
  const r = round2(Math.max(0, n));
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
}

/** The shop is listed among customers, but goods moved to it stay in the separate shop account. */
export const SHOP_CUSTOMER = "Do‘kon";

export function isShopCustomer(name: string): boolean {
  const n = name
    .trim()
    .toLocaleLowerCase()
    .replace(/[‘’ʻʼ\`']/g, "")
    .replace(/\s+/g, "");
  return n === "dokon" || n === "дукон" || n === "магазин";
}

function defaultWeightFor(deviceType?: string): string {
  if (deviceType === "laptop") return "2.5";
  if (deviceType === "hair_dryer") return "1.5";
  if (deviceType === "vacuum") return "4";
  if (deviceType === "phone" || deviceType === "watch" || deviceType === "headphones") return "0.5";
  return "1.5";
}

export function CartSheet({
  open,
  stock,
  showCost,
  presetCustomer,
  initialDraft,
  onClose,
  onSuccess,
}: {
  open: boolean;
  stock?: StockItem[];
  showCost: boolean;
  presetCustomer?: string;
  initialDraft?: SaleDraft | null;
  onClose: () => void;
  onSuccess: (batchId?: number) => void;
}) {
  const [step, setStep] = useState<Step>("items");
  const [receiptBatch, setReceiptBatch] = useState<number | null>(null);
  const [loadedStock, setLoadedStock] = useState<StockItem[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [suggestedPrices, setSuggestedPrices] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);

  const [selectedCustomer, setSelectedCustomer] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");

  const [itemQuery, setItemQuery] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [unitPrices, setUnitPrices] = useState<Record<string, string>>({});
  const [weights, setWeights] = useState<Record<string, string>>({});

  const [saleDate, setSaleDate] = useState(todayIso);
  const [fxRate, setFxRate] = useState("1450");
  const [lastFx, setLastFx] = useState("1450");
  const [cargoMode, setCargoMode] = useState<"kg" | "total">("kg");
  const [cargoValue, setCargoValue] = useState("10");
  const [lossConfirm, setLossConfirm] = useState(false);

  const [paidCurrency, setPaidCurrency] = useState<"USD" | "KRW">("USD");
  const [paidAmount, setPaidAmount] = useState("0");
  const [paidFxRate, setPaidFxRate] = useState("");
  const [quickChoice, setQuickChoice] = useState<"all" | "cargo" | "credit" | "custom">("credit");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    if (!open && receiptBatch === null) return;
    return lockBodyScroll();
  }, [open, receiptBatch]);

  useEffect(() => {
    if (!open) return;
    setStep("items");
    setError(null);
    setLossConfirm(false);
    setCustomerQuery("");
    setRequestId(newRequestId());
    setItemQuery("");
    setPaidCurrency("USD");
    setPaidAmount("0");
    setQuickChoice("credit");

    if (initialDraft) {
      setSelectedCustomer(initialDraft.customer || presetCustomer || "");
      setSaleDate(initialDraft.saleDate || todayIso());
      setFxRate(initialDraft.fxRate || "1450");
      setPaidFxRate(initialDraft.fxRate || "");
      setCargoMode(initialDraft.cargoMode);
      setCargoValue(initialDraft.cargoValue || "10");
      const nextCart: Record<string, number> = {};
      const nextPrices: Record<string, string> = {};
      const nextWeights: Record<string, string> = {};
      for (const [k, v] of Object.entries(initialDraft.items)) {
        if (v && v.qty > 0) {
          nextCart[k] = v.qty;
          if (v.unitPriceUsd) nextPrices[k] = v.unitPriceUsd;
          if (v.weightKg) nextWeights[k] = v.weightKg;
        }
      }
      setCart(nextCart);
      setUnitPrices(nextPrices);
      setWeights(nextWeights);
    } else {
      setSelectedCustomer(presetCustomer ?? "");
      setSaleDate(todayIso());
      setCargoMode("kg");
      setCargoValue("10");
      setCart({});
      setUnitPrices({});
      setWeights({});
    }

    setLoading(true);
    let cancelled = false;
    void Promise.all([
      api<Record<string, unknown>>("view", { view: "export_sales" }).catch(() => ({})),
      api<Record<string, unknown>>("view", { view: "sale_prices" }).catch(() => ({})),
    ])
      .then(([salesRes, priceRes]) => {
        if (cancelled) return;
        const sRec = (salesRes ?? {}) as Record<string, unknown>;
        const pRec = (priceRes ?? {}) as Record<string, unknown>;
        const list = Array.isArray(sRec.customers) ? sRec.customers : [];
        const parsedCustomers = list
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
          .map((item) => ({
            id: Number(item.id ?? 0),
            name: String(item.name ?? ""),
            balance: Number(item.balance ?? 0),
          }))
          .filter((c) => c.name);
        if (!parsedCustomers.some((c) => isShopCustomer(c.name))) {
          parsedCustomers.unshift({ id: -1, name: SHOP_CUSTOMER, balance: 0 });
        }
        setCustomers(parsedCustomers);
        if ((!stock || stock.length === 0) && Array.isArray(sRec.stock)) {
          setLoadedStock(sRec.stock as StockItem[]);
        }
        const fxFromServer =
          (typeof sRec.last_fx_rate === "string" && sRec.last_fx_rate.trim()) ||
          (typeof pRec.last_fx_rate === "string" && pRec.last_fx_rate.trim()) ||
          "";
        if (fxFromServer) {
          setLastFx(fxFromServer);
          if (!initialDraft?.fxRate) {
            setFxRate(fxFromServer);
            setPaidFxRate(fxFromServer);
          }
        }
        if (typeof pRec.today === "string" && pRec.today.length === 10 && !initialDraft?.saleDate) {
          setSaleDate(pRec.today);
        }
        if (pRec.prices && typeof pRec.prices === "object") {
          const map: Record<string, number> = {};
          for (const [k, v] of Object.entries(pRec.prices as Record<string, unknown>)) {
            if (typeof v === "number" && Number.isFinite(v) && v > 0) map[k] = v;
          }
          setSuggestedPrices(map);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, presetCustomer, initialDraft, stock]);

  const effectiveStock = stock && stock.length > 0 ? stock : loadedStock;

  const groups = useMemo<ModelGroup[]>(() => {
    const map = new Map<string, { model: string; lots: StockItem[]; available: number; device_type?: string }>();
    for (const lot of effectiveStock) {
      if (!(lot.available > 0)) continue;
      const key = lot.model;
      const cur = map.get(key);
      if (cur) {
        cur.lots.push(lot);
        cur.available += lot.available;
      } else {
        map.set(key, { model: lot.model, lots: [lot], available: lot.available, device_type: lot.device_type });
      }
    }
    return [...map.entries()].map(([key, g]) => {
      let costSum = 0;
      let qtySum = 0;
      for (const l of g.lots) {
        costSum += unitCostKrw(l) * l.available;
        qtySum += l.available;
      }
      return {
        key,
        model: g.model,
        lots: g.lots,
        available: g.available,
        device_type: g.device_type,
        specs: paramsOf(g.lots[0] as Record<string, unknown>),
        avgCostKrw: qtySum > 0 ? Math.round(costSum / qtySum) : 0,
      };
    });
  }, [effectiveStock]);

  const filteredGroups = useMemo(() => {
    const q = itemQuery.trim().toLocaleLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) => g.model.toLocaleLowerCase().includes(q) || g.specs.toLocaleLowerCase().includes(q),
    );
  }, [groups, itemQuery]);

  const selectedGroups = useMemo(
    () =>
      groups
        .map((g) => ({ group: g, qty: Math.min(g.available, Math.max(0, cart[g.key] ?? 0)) }))
        .filter((x) => x.qty > 0),
    [groups, cart],
  );

  const totalQty = useMemo(() => selectedGroups.reduce((s, x) => s + x.qty, 0), [selectedGroups]);

  const activeCustomer = useMemo(
    () => customers.find((c) => c.name.toLocaleLowerCase() === selectedCustomer.trim().toLocaleLowerCase()) ?? null,
    [customers, selectedCustomer],
  );

  const shopSelected = isShopCustomer(selectedCustomer);
  const oldBalanceCents = shopSelected ? 0 : (activeCustomer?.balance ?? 0);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(q));
  }, [customers, customerQuery]);

  const typedCustomer = customerQuery.trim();
  const typedIsExisting = customers.some((c) => c.name.toLowerCase() === typedCustomer.toLowerCase());

  const chooseCustomer = (name: string) => {
    setSelectedCustomer(name);
    setCustomerQuery("");
    setError(null);
  };

  const preparePricingDefaults = () => {
    const fx = numVal(fxRate) > 0 ? numVal(fxRate) : 1450;
    const nextW = { ...weights };
    const nextP = { ...unitPrices };
    for (const { group } of selectedGroups) {
      if (nextW[group.key] === undefined || nextW[group.key] === "") {
        nextW[group.key] = defaultWeightFor(group.device_type);
      }
      if (nextP[group.key] === undefined || nextP[group.key] === "") {
        const catalogPrice = suggestedPrices[group.model];
        if (catalogPrice && catalogPrice > 0) {
          nextP[group.key] = fmtUsdInput(catalogPrice);
        } else if (group.avgCostKrw > 0) {
          const wNum = numVal(nextW[group.key]);
          const cg = cargoMode === "kg" ? numVal(cargoValue) * wNum : 0;
          nextP[group.key] = fmtUsdInput(Math.ceil(group.avgCostKrw / fx + cg));
        } else {
          nextP[group.key] = "";
        }
      }
    }
    setWeights(nextW);
    setUnitPrices(nextP);
  };

  const pricing = useMemo(() => {
    const fx = numVal(fxRate);
    const cgRaw = numVal(cargoValue);
    let totalWeightKg = 0;
    for (const { group, qty } of selectedGroups) {
      const w = numVal(weights[group.key] ?? "0");
      totalWeightKg += w * qty;
    }
    const tariffPerKg =
      cargoMode === "kg" ? cgRaw : totalWeightKg > 0 ? cgRaw / totalWeightKg : 0;
    const totalCargoUsd = cargoMode === "kg" ? totalWeightKg * cgRaw : cgRaw;

    const lines = selectedGroups.map(({ group, qty }) => {
      const w = numVal(weights[group.key] ?? "0");
      const priceUsd = round2(numVal(unitPrices[group.key] ?? "0"));
      const buyUsd = fx > 0 ? group.avgCostKrw / fx : 0;
      const cargoPerUnit =
        cargoMode === "kg"
          ? w * tariffPerKg
          : totalWeightKg > 0
            ? w * tariffPerKg
            : totalQty > 0
              ? totalCargoUsd / totalQty
              : 0;
      const unitCostUsd = round2(buyUsd + cargoPerUnit);
      const diffUsd = round2(priceUsd - unitCostUsd);
      return {
        group,
        qty,
        weightKg: w,
        priceUsd,
        unitCostUsd,
        diffUsd,
        lineTotalUsd: round2(priceUsd * qty),
        lineCostUsd: round2(unitCostUsd * qty),
      };
    });

    const totalUsd = round2(lines.reduce((s, l) => s + l.lineTotalUsd, 0));
    const totalCostUsd = round2(lines.reduce((s, l) => s + l.lineCostUsd, 0));
    const totalCents = Math.round(totalUsd * 100);
    const totalCostCents = Math.round(totalCostUsd * 100);
    const hasLoss = !shopSelected && showCost && lines.some((l) => l.priceUsd > 0 && l.priceUsd < l.unitCostUsd);
    const valid =
      fx > 0 &&
      cgRaw >= 0 &&
      lines.length > 0 &&
      lines.every((l) => l.weightKg >= 0 && (shopSelected || l.priceUsd > 0));

    return {
      fx,
      totalWeightKg: round2(totalWeightKg),
      tariffPerKg,
      totalCargoUsd: round2(totalCargoUsd),
      lines,
      totalUsd,
      totalCostUsd,
      totalCents,
      totalCostCents,
      hasLoss,
      valid,
    };
  }, [selectedGroups, fxRate, cargoMode, cargoValue, weights, unitPrices, totalQty, showCost, shopSelected]);

  const shopBaseKrw = useMemo(
    () => selectedGroups.reduce((sum, { group, qty }) => sum + group.avgCostKrw * qty, 0),
    [selectedGroups],
  );
  const shopBaseUsd = pricing.fx > 0 ? shopBaseKrw / pricing.fx : 0;
  const shopTotalUsd = shopBaseUsd + pricing.totalCargoUsd;
  const shopTotalKrw = Math.round(shopBaseKrw + pricing.totalCargoUsd * pricing.fx);

  const setQty = (key: string, max: number, next: number) => {
    const clamped = Math.min(max, Math.max(0, Math.trunc(next) || 0));
    setCart((prev) => {
      const copy = { ...prev };
      if (clamped === 0) delete copy[key];
      else copy[key] = clamped;
      return copy;
    });
  };

  const switchCargoMode = (nextMode: "kg" | "total") => {
    if (nextMode === cargoMode) return;
    if (nextMode === "kg") {
      const perKg = pricing.totalWeightKg > 0 ? round2(pricing.totalCargoUsd / pricing.totalWeightKg) : 0;
      setCargoValue(String(perKg));
    } else {
      setCargoValue(String(round2(pricing.totalCargoUsd)));
    }
    setCargoMode(nextMode);
  };

  const applyMarkup = (n: number) => {
    if (pricing.fx <= 0) {
      setError("Avval dollar kursini to‘g‘ri kiriting.");
      return;
    }
    const next: Record<string, string> = { ...unitPrices };
    for (const line of pricing.lines) {
      const base = line.unitCostUsd;
      const marked = n === 30 ? round2(base + 30) : round2(base * (1 + n / 100));
      next[line.group.key] = fmtUsdInput(marked);
    }
    setUnitPrices(next);
    setLossConfirm(false);
    setError(null);
  };

  const handleSaveDraft = () => {
    const items: SaleDraft["items"] = {};
    for (const { group, qty } of selectedGroups) {
      items[group.key] = {
        qty,
        unitPriceUsd: unitPrices[group.key] ?? "",
        weightKg: weights[group.key] ?? "",
      };
    }
    saveSaleDraft({
      customer: selectedCustomer.trim(),
      saleDate,
      fxRate,
      cargoMode,
      cargoValue,
      items,
      savedAt: new Date().toISOString(),
    });
    showToast("✓ Qoralama saqlandi");
    onClose();
  };

  const goStep2 = () => {
    setError(null);
    if (!selectedCustomer.trim()) {
      setError("Avval mijozni tanlang.");
      return;
    }
    if (selectedGroups.length === 0) {
      setError("Kamida bitta mahsulot tanlang.");
      return;
    }
    preparePricingDefaults();
    setStep("price");
  };

  const goStep3 = (forceLoss = false) => {
    setError(null);
    if (!pricing.valid) {
      setError("Kurs, narx, vazn va kargoni tekshiring.");
      return;
    }
    if (pricing.hasLoss && !forceLoss) {
      setLossConfirm(true);
      return;
    }
    setLossConfirm(false);
    setPaidFxRate((prev) => prev || fxRate || lastFx);
    const cargoDueCents = Math.max(0, pricing.totalCents + Math.min(0, oldBalanceCents));
    setPaidCurrency("USD");
    setPaidAmount(fmtUsdInput(cargoDueCents / 100));
    setQuickChoice("cargo");
    setStep("checkout");
  };

  const effectivePayFx = numVal(paidFxRate || fxRate || lastFx);
  const paidRawNum = numVal(paidAmount);
  const paidUsdCents = useMemo(() => {
    if (paidRawNum <= 0) return 0;
    if (paidCurrency === "USD") return Math.round(paidRawNum * 100);
    if (effectivePayFx <= 0) return 0;
    return Math.round((paidRawNum / effectivePayFx) * 100);
  }, [paidRawNum, paidCurrency, effectivePayFx]);

  const paidKrwPreview = useMemo(() => {
    if (paidRawNum <= 0) return 0;
    if (paidCurrency === "KRW") return Math.round(paidRawNum);
    if (effectivePayFx <= 0) return 0;
    return Math.round(paidRawNum * effectivePayFx);
  }, [paidRawNum, paidCurrency, effectivePayFx]);

  const dueAllCents = Math.max(0, oldBalanceCents + pricing.totalCents);
  const dueCargoCents = Math.max(0, pricing.totalCents + Math.min(0, oldBalanceCents));
  const afterBalanceCents = oldBalanceCents + pricing.totalCents - paidUsdCents;

  const setQuickPay = (kind: "all" | "cargo" | "credit", curr: "USD" | "KRW" = paidCurrency) => {
    setQuickChoice(kind);
    const targetCents = kind === "all" ? dueAllCents : kind === "cargo" ? dueCargoCents : 0;
    if (targetCents <= 0) {
      setPaidAmount("0");
      return;
    }
    if (curr === "KRW") {
      const fx = effectivePayFx > 0 ? effectivePayFx : 1450;
      setPaidAmount(String(Math.round((targetCents / 100) * fx)));
    } else {
      setPaidAmount(fmtUsdInput(targetCents / 100));
    }
  };

  const switchPaidCurrency = (next: "USD" | "KRW") => {
    if (next === paidCurrency) return;
    setPaidCurrency(next);
    if (quickChoice !== "custom") {
      setQuickPay(quickChoice, next);
    } else if (paidRawNum > 0 && effectivePayFx > 0) {
      if (next === "KRW") setPaidAmount(String(Math.round(paidRawNum * effectivePayFx)));
      else setPaidAmount(fmtUsdInput(paidRawNum / effectivePayFx));
    }
  };

  const commitShopTransfer = async () => {
    const payload = {
      mode: "priced",
      fx_rate: fxRate.trim().replace(",", "."),
      cargo_mode: cargoMode,
      cargo_value: (cargoValue.trim() || "0").replace(",", "."),
      items: selectedGroups.map(({ group, qty }) => ({
        lots: group.lots.map((lot) => lot.id),
        qty,
        weight_kg: String(numVal(weights[group.key] ?? "0")),
      })),
    };
    setBusy(true);
    try {
      await runAction(
        "ombor_cart_sell",
        [SHOP_CUSTOMER, saleDate || todayIso(), JSON.stringify(payload), fxRate.trim().replace(",", "."), "nasiya", "0", "USD", "", "", "USD"],
        requestId,
      );
      clearSaleDraft();
      showToast("✓ Do‘konga berildi");
      onSuccess();
    } catch (err: unknown) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const commitSale = async () => {
    setError(null);
    if (!selectedCustomer.trim()) {
      setError("Mijozni tanlang.");
      return;
    }
    if (!pricing.valid) {
      setError("Mahsulot narxlarini tekshiring.");
      return;
    }
    if (shopSelected) {
      await commitShopTransfer();
      return;
    }
    if (paidRawNum < 0 || !Number.isFinite(paidRawNum)) {
      setError("To‘lov summasini tekshiring.");
      return;
    }
    if (paidRawNum > 0 && effectivePayFx <= 0) {
      setError("To‘lov kursini (1 $ = … ₩) kiriting.");
      return;
    }

    const payload = {
      mode: "priced",
      fx_rate: fxRate.trim().replace(",", "."),
      cargo_mode: cargoMode,
      cargo_value: (cargoValue.trim() || "0").replace(",", "."),
      items: pricing.lines.map((l) => ({
        lots: l.group.lots.map((lot) => lot.id),
        qty: l.qty,
        unit_price_usd: fmtUsdInput(l.priceUsd),
        weight_kg: String(l.weightKg),
      })),
    };

    const pRateStr = (paidFxRate.trim() || fxRate.trim() || lastFx).replace(",", ".");
    const sendMode =
      quickChoice === "all" && paidUsdCents === dueAllCents
        ? "all"
        : quickChoice === "cargo" && paidUsdCents === dueCargoCents
          ? "full"
          : "nasiya";

    setBusy(true);
    try {
      const res = await runAction(
        "ombor_cart_sell",
        [
          selectedCustomer.trim(),
          saleDate || todayIso(),
          JSON.stringify(payload),
          fxRate.trim().replace(",", "."),
          sendMode,
          sendMode === "nasiya" ? (paidRawNum > 0 ? paidAmount.trim().replace(",", ".") : "0") : "",
          paidCurrency,
          pRateStr,
          "",
          "USD",
        ],
        requestId,
      );
      clearSaleDraft();
      const rawResult = res && typeof res === "object" && "result" in res ? (res as { result?: unknown }).result : undefined;
      const batchId = typeof rawResult === "number" ? rawResult : undefined;
      showToast("✓ Sotuv saqlandi");
      if (batchId) {
        setReceiptBatch(batchId);
      } else {
        onSuccess(batchId);
      }
    } catch (err: unknown) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const copyQuote = async () => {
    const lines = [
      "DODA TECH · Narx taklifi (" + formatDateDot(saleDate) + ")",
      "Mijoz: " + selectedCustomer.trim(),
      "",
      ...pricing.lines.map(
        (l, i) =>
          String(i + 1) + ". " + l.group.model + " — " + l.qty + " dona × " + usd(Math.round(l.priceUsd * 100)) + " = " + usd(Math.round(l.lineTotalUsd * 100)),
      ),
      "",
      "Kargo narxga kiritilgan",
      "Jami: " + usd(pricing.totalCents),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(lines);
      showToast("✓ Nusxalandi");
    } catch {
      showToast("Nusxalash imkoni bo‘lmadi");
    }
  };

  const downloadQuoteCsv = () => {
    const rows = [
      ["DODA TECH", "Narx taklifi", formatDateDot(saleDate), selectedCustomer.trim()],
      ["Mahsulot", "Soni", "Narx ($)", "Jami ($)"],
      ...pricing.lines.map((l) => [l.group.model, String(l.qty), fmtUsdInput(l.priceUsd), fmtUsdInput(l.lineTotalUsd)]),
      ["Jami", String(totalQty), "", fmtUsdInput(pricing.totalUsd)],
    ];
    const csv = rows.map((r) => r.map((c) => '"' + c.replaceAll('"', '""') + '"').join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "DODA-narx-taklifi-" + saleDate + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  if (receiptBatch !== null) {
    return (
      <ReceiptSheet
        target={{ batch: receiptBatch }}
        onClose={() => {
          const finished = receiptBatch;
          setReceiptBatch(null);
          onSuccess(finished);
        }}
      />
    );
  }

  if (!open) return null;

  const stepIndex = step === "items" ? 1 : step === "price" || step === "quote" ? 2 : 3;
  const stepTitle =
    step === "items"
      ? "1. Mahsulotlar"
      : step === "price"
        ? "2. Narx belgilash"
        : step === "quote"
          ? "Narx taklifi"
          : shopSelected
            ? "3. Do‘konga berish"
            : "3. To‘lov";

  return createPortal(
    <div className="sheet-root">
      <div className="sheet-backdrop" onClick={() => !busy && onClose()} />
      <div
        className="sheet sale-wizard-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={stepTitle}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sale-wizard-head noprint">
          <h2>{stepTitle}</h2>
          <Button
            variant="tinted"
            size="s"
            disabled={busy}
            onClick={() => {
              if (step === "items") onClose();
              else if (step === "price") setStep("items");
              else if (step === "quote") setStep("price");
              else setStep("price");
            }}
          >
            {step === "items" ? "Yopish" : "← Orqaga"}
          </Button>
        </div>

        <div className="sale-wizard-steps noprint" aria-hidden="true">
          <span className={stepIndex >= 1 ? "sale-wizard-step is-active" : "sale-wizard-step"} />
          <span className={stepIndex >= 2 ? "sale-wizard-step is-active" : "sale-wizard-step"} />
          <span className={stepIndex >= 3 ? "sale-wizard-step is-active" : "sale-wizard-step"} />
        </div>

        {error ? <p className="sheet-error">{error}</p> : null}

        {step === "items" ? (
          <>
            <div className="sale-wizard-card">
              <span className="field-label">Mijoz</span>
              {selectedCustomer ? (
                <>
                  <div className="sales-line">
                    <strong>{selectedCustomer}</strong>
                    <button
                      type="button"
                      className="cart-icon-btn"
                      aria-label="Mijozni o‘zgartirish"
                      onClick={() => {
                        setSelectedCustomer("");
                        setCustomerQuery("");
                      }}
                    >
                      <Glyph name="X" size={16} />
                    </button>
                  </div>
                  {activeCustomer ? (
                    <div className="sale-wizard-row">
                      <span className="row-sub">Joriy hisob</span>
                      <span className={"sales-pill sales-pill--" + balanceTone(activeCustomer.balance)}>
                        {balanceText(activeCustomer.balance)}
                      </span>
                    </div>
                  ) : null}
                </>
              ) : (
                <>
                  <SearchBar value={customerQuery} onChange={setCustomerQuery} placeholder="Mijoz ismi…" />
                  {typedCustomer && !typedIsExisting ? (
                    <button type="button" className="row-card cart-cust-row is-new" onClick={() => chooseCustomer(typedCustomer)}>
                      <div className="row-body">
                        <span className="row-title">+ Yangi mijoz: {typedCustomer}</span>
                        <span className="row-sub">Shu nom bilan sotuv ochish</span>
                      </div>
                      <Glyph name="ChevronRight" size={18} />
                    </button>
                  ) : null}
                  {loading ? <p className="row-sub">Mijozlar yuklanmoqda…</p> : null}
                  <div className="cart-list">
                    {filteredCustomers.map((c) => (
                      <button key={c.id} type="button" className="row-card cart-cust-row" onClick={() => chooseCustomer(c.name)}>
                        <div className="row-body">
                          <span className="row-title">{c.name}</span>
                          <span className="row-sub">{isShopCustomer(c.name) ? "Alohida hisob" : balanceText(c.balance)}</span>
                        </div>
                        <Glyph name="ChevronRight" size={18} />
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <SearchBar value={itemQuery} onChange={setItemQuery} placeholder="Modelni qidirish…" />

            <div className="sale-wizard-card">
              {loading && groups.length === 0 ? (
                <span className="row-sub">Ombor yuklanmoqda…</span>
              ) : filteredGroups.length === 0 ? (
                <span className="row-sub">Omborda mos mahsulot topilmadi.</span>
              ) : (
                filteredGroups.map((g) => {
                  const q = cart[g.key] ?? 0;
                  return (
                    <div key={g.key} className="sales-kv-row">
                      <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0, flex: 1 }}>
                        <DeviceIconBadge type={g.device_type} size={17} />
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ display: "block", fontSize: 14, color: "var(--ink)" }}>{g.model}</strong>
                          {g.specs ? <span className="row-sub" style={{ display: "block" }}>{g.specs}</span> : null}
                          <span className="sales-pill" style={{ marginTop: 4 }}>{g.available} dona</span>
                        </div>
                      </div>
                      <div className="sale-stepper">
                        <button type="button" aria-label="Kamaytirish" onClick={() => setQty(g.key, g.available, q - 1)}>
                          −
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={g.available}
                          aria-label={g.model}
                          value={q}
                          onChange={(e) => setQty(g.key, g.available, Number(e.target.value))}
                        />
                        <button type="button" aria-label="Oshirish" onClick={() => setQty(g.key, g.available, q + 1)}>
                          +
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="sale-wizard-card">
              <strong>Savatcha</strong>
              {selectedCustomer ? (
                <div className="sales-kv-row">
                  <span>{selectedCustomer}</span>
                  <strong>{balanceText(oldBalanceCents)}</strong>
                </div>
              ) : null}
              {selectedGroups.map(({ group, qty }) => (
                <div key={group.key} className="sales-kv-row">
                  <span>{group.model}</span>
                  <strong>{qty} dona</strong>
                </div>
              ))}
              <div className="sales-kv-row is-total">
                <span>Jami</span>
                <strong>{totalQty} dona</strong>
              </div>
              <div className="sale-wizard-actions">
                <Button onClick={goStep2} disabled={selectedGroups.length === 0}>
                  Narx belgilash →
                </Button>
                <Button variant="tinted" onClick={handleSaveDraft} disabled={selectedGroups.length === 0}>
                  Qoralama saqlash
                </Button>
              </div>
            </div>
          </>
        ) : null}

        {step === "price" ? (
          <>
            <div className="sale-wizard-card">
              <div className="sale-wizard-row">
                <strong>{selectedCustomer}</strong>
                <span className={"sales-pill sales-pill--" + balanceTone(oldBalanceCents)}>
                  {balanceText(oldBalanceCents)}
                </span>
              </div>
              <div className="sale-wizard-grid">
                <label className="sale-wizard-field">
                  1 USD · KRW
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={fxRate}
                    onChange={(e) => setFxRate(e.target.value)}
                  />
                </label>
                <label className="sale-wizard-field">
                  {cargoMode === "kg" ? "Kargo $/kg" : "Jami kargo $"}
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={cargoValue}
                    onChange={(e) => setCargoValue(e.target.value)}
                  />
                </label>
              </div>
              <div className="sale-wizard-row">
                <div className="sale-chip-row">
                  <button
                    type="button"
                    className={cargoMode === "kg" ? "sale-chip is-active" : "sale-chip"}
                    onClick={() => switchCargoMode("kg")}
                  >
                    $/kg
                  </button>
                  <button
                    type="button"
                    className={cargoMode === "total" ? "sale-chip is-active" : "sale-chip"}
                    onClick={() => switchCargoMode("total")}
                  >
                    Jami $
                  </button>
                </div>
                <span className="row-sub">
                  {pricing.totalWeightKg} kg · {usd(Math.round(pricing.totalCargoUsd * 100))}
                </span>
              </div>
              <label className="sale-wizard-field">
                Sana
                <input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
              </label>
            </div>

            {pricing.lines.map((line) => (
              <div key={line.group.key} className="sale-wizard-card">
                <div className="sale-wizard-row">
                  <strong>{line.group.model}</strong>
                  <span className="sales-pill">{line.qty} dona</span>
                </div>
                {showCost && line.group.avgCostKrw > 0 ? (
                  <span className="row-sub">Xarid {won(line.group.avgCostKrw)} / dona</span>
                ) : null}
                <div className="sale-wizard-grid">
                  <label className="sale-wizard-field">
                    Vazn kg / dona
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={weights[line.group.key] ?? ""}
                      onChange={(e) => setWeights((prev) => ({ ...prev, [line.group.key]: e.target.value }))}
                    />
                  </label>
                  {shopSelected ? null : (
                  <label className="sale-wizard-field">
                    Sotuv $ / dona
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={unitPrices[line.group.key] ?? ""}
                      onChange={(e) => {
                        setLossConfirm(false);
                        setUnitPrices((prev) => ({ ...prev, [line.group.key]: e.target.value }));
                      }}
                    />
                  </label>
                  )}
                </div>
                {shopSelected && pricing.fx > 0 ? (
                  <div className="sale-wizard-row">
                    <span className="row-sub">
                      Asosiy narx {usd(Math.round((line.group.avgCostKrw / pricing.fx) * 100))} / dona
                    </span>
                    <span className="row-sub">Tannarx + kargo {usd(Math.round(line.unitCostUsd * 100))} / dona</span>
                  </div>
                ) : null}
                {!shopSelected && showCost && pricing.fx > 0 ? (
                  <div className="sale-wizard-row">
                    <span className="row-sub">Tannarx {usd(Math.round(line.unitCostUsd * 100))}</span>
                    <span
                      className={"sales-pill " + (line.diffUsd < 0 ? "sales-pill--red" : "sales-pill--green")}
                    >
                      {line.diffUsd < 0 ? "Zarar −" : "Farq +"}
                      {usd(Math.round(Math.abs(line.diffUsd) * 100))} / dona
                    </span>
                  </div>
                ) : null}
              </div>
            ))}

            <div className="sale-wizard-card">
              <strong>Umumiy hisob</strong>
              {shopSelected ? (
                <>
                  <span className="row-sub">Do‘konga ustama qo‘shilmaydi: faqat asosiy narx va kargo.</span>
                  <div className="sales-kv-row">
                    <span>Asosiy narx</span>
                    <strong>{usd(Math.round(shopBaseUsd * 100))}</strong>
                  </div>
                  <div className="sales-kv-row">
                    <span>Kargo</span>
                    <strong>{usd(Math.round(pricing.totalCargoUsd * 100))}</strong>
                  </div>
                  <div className="sales-kv-row">
                    <span>Kurs</span>
                    <strong>1 $ = {fxRate} ₩</strong>
                  </div>
                  <div className="sales-kv-row">
                    <span>Won hisobida</span>
                    <strong>{won(shopTotalKrw)}</strong>
                  </div>
                </>
              ) : showCost ? (
                <>
                  <span className="row-sub">Barcha modellarga ustama</span>
                  <div className="sale-chip-row">
                    {[3, 5, 10, 30].map((n) => (
                      <button key={n} type="button" className="sale-chip" onClick={() => applyMarkup(n)}>
                        {n === 30 ? "+$30" : "+" + n + "%"}
                      </button>
                    ))}
                  </div>
                  <div className="sales-kv-row">
                    <span>Tannarx</span>
                    <strong>{usd(pricing.totalCostCents)}</strong>
                  </div>
                  <div className="sales-kv-row">
                    <span>Taxminiy farq</span>
                    <span
                      className={
                        "sales-pill " +
                        (pricing.totalCents < pricing.totalCostCents ? "sales-pill--red" : "sales-pill--green")
                      }
                    >
                      {pricing.totalCents < pricing.totalCostCents ? "−" : "+"}
                      {usd(Math.abs(pricing.totalCents - pricing.totalCostCents))}
                    </span>
                  </div>
                </>
              ) : null}
              <div className="sales-kv-row is-total">
                <span>Jami</span>
                <strong>{usd(shopSelected ? Math.round(shopTotalUsd * 100) : pricing.totalCents)}</strong>
              </div>

              {lossConfirm ? (
                <div className="sales-warn-box">
                  <strong>Zararga sotiladigan mahsulot bor. Davom etasizmi?</strong>
                  <div className="sale-wizard-actions-row">
                    <Button onClick={() => goStep3(true)}>Ha, davom etish</Button>
                    <Button variant="tinted" onClick={() => setLossConfirm(false)}>Bekor qilish</Button>
                  </div>
                </div>
              ) : (
                <div className="sale-wizard-actions">
                  <Button onClick={() => goStep3(false)} disabled={!pricing.valid}>
                    {shopSelected ? "Do‘konga berish →" : "To‘lovga o‘tish →"}
                  </Button>
                  <div className="sale-wizard-actions-row">
                    {shopSelected ? null : (
                    <Button variant="tinted" onClick={() => setStep("quote")} disabled={!pricing.valid}>
                      Narx taklifi
                    </Button>
                    )}
                    <Button variant="tinted" onClick={handleSaveDraft}>
                      Qoralama saqlash
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : null}

        {step === "quote" ? (
          <div className="sale-wizard-card">
            <div className="sale-wizard-row">
              <strong style={{ fontSize: 18 }}>DODA TECH</strong>
              <span className="sales-pill">{formatDateDot(saleDate)}</span>
            </div>
            <strong>Narx taklifi</strong>
            <span className="row-sub">Mijoz · {selectedCustomer}</span>
            <table className="sale-quote-table">
              <thead>
                <tr>
                  <th>Mahsulot</th>
                  <th>Soni</th>
                  <th>Narx</th>
                  <th>Jami</th>
                </tr>
              </thead>
              <tbody>
                {pricing.lines.map((l) => (
                  <tr key={l.group.key}>
                    <td>
                      <strong>{l.group.model}</strong>
                      {l.group.specs ? <div className="row-sub">{l.group.specs}</div> : null}
                    </td>
                    <td>{l.qty}</td>
                    <td>{usd(Math.round(l.priceUsd * 100))}</td>
                    <td>{usd(Math.round(l.lineTotalUsd * 100))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <span className="row-sub">Kargo narxga kiritilgan</span>
            <div className="sales-kv-row is-total">
              <span>Yangi mahsulotlar</span>
              <strong>{usd(pricing.totalCents)}</strong>
            </div>
            <div className="sale-wizard-actions noprint">
              <div className="sale-wizard-actions-row">
                <Button onClick={() => void copyQuote()}>Nusxalash</Button>
                <Button variant="tinted" onClick={downloadQuoteCsv}>Excel · CSV</Button>
              </div>
              <div className="sale-wizard-actions-row">
                <Button variant="tinted" onClick={() => window.print()}>Chop etish</Button>
                <Button variant="tinted" onClick={() => setStep("price")}>Sotuvga qaytish</Button>
              </div>
            </div>
          </div>
        ) : null}

        {step === "checkout" && shopSelected ? (
          <div className="sale-wizard-card">
            <strong>{SHOP_CUSTOMER}</strong>
            <span className="row-sub">Do‘kon hisobi mijozlar sotuvidan alohida yuritiladi.</span>
            <div className="sales-kv-row">
              <span>Asosiy narx</span>
              <strong>{usd(Math.round(shopBaseUsd * 100))}</strong>
            </div>
            <div className="sales-kv-row">
              <span>Kargo</span>
              <strong>{usd(Math.round(pricing.totalCargoUsd * 100))}</strong>
            </div>
            <div className="sales-kv-row">
              <span>Kurs</span>
              <strong>1 $ = {fxRate} ₩</strong>
            </div>
            <div className="sales-kv-row is-total">
              <span>Jami</span>
              <strong>{usd(Math.round(shopTotalUsd * 100))} · {won(shopTotalKrw)}</strong>
            </div>
            <Button disabled={busy} onClick={() => void commitSale()}>
              {busy ? "Saqlanmoqda…" : "Do‘konga berishni tasdiqlash"}
            </Button>
          </div>
        ) : null}

        {step === "checkout" && !shopSelected ? (
          <>
            <div className="sale-wizard-card">
              <strong>{selectedCustomer}</strong>
              <div className="sales-kv-row">
                <span>{oldBalanceCents < 0 ? "Oldingi avans" : "Oldingi qarz"}</span>
                <strong>{usd(Math.abs(oldBalanceCents))}</strong>
              </div>
              <div className="sales-kv-row">
                <span>Yangi sotuv</span>
                <strong>{usd(pricing.totalCents)}</strong>
              </div>
              <div className="sales-kv-row is-total">
                <span>Jami</span>
                <strong>{balanceText(oldBalanceCents + pricing.totalCents)}</strong>
              </div>
              <div className="sales-hint">
                To‘lov avval eng eski qarzni yopadi. Ortiqcha pul avans bo‘ladi.
              </div>
            </div>

            <div className="sale-wizard-card">
              <div className="sale-chip-row">
                <button
                  type="button"
                  className={quickChoice === "all" ? "sale-chip is-active" : "sale-chip"}
                  onClick={() => setQuickPay("all")}
                >
                  To‘liq ({usd(dueAllCents)})
                </button>
                <button
                  type="button"
                  className={quickChoice === "cargo" ? "sale-chip is-active" : "sale-chip"}
                  onClick={() => setQuickPay("cargo")}
                >
                  Faqat shu yuk ({usd(dueCargoCents)})
                </button>
                <button
                  type="button"
                  className={quickChoice === "credit" ? "sale-chip is-active" : "sale-chip"}
                  onClick={() => setQuickPay("credit")}
                >
                  Qarzga
                </button>
              </div>

              <div className="sale-chip-row">
                <button
                  type="button"
                  className={paidCurrency === "USD" ? "sale-chip is-active" : "sale-chip"}
                  onClick={() => switchPaidCurrency("USD")}
                >
                  USD ($)
                </button>
                <button
                  type="button"
                  className={paidCurrency === "KRW" ? "sale-chip is-active" : "sale-chip"}
                  onClick={() => switchPaidCurrency("KRW")}
                >
                  KRW (₩)
                </button>
              </div>

              <label className="sale-wizard-field">
                Hozir olindi · {paidCurrency}
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={paidAmount}
                  onChange={(e) => {
                    setQuickChoice("custom");
                    setPaidAmount(e.target.value);
                  }}
                />
              </label>

              {paidRawNum > 0 ? (
                <div className="sales-hint" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <label className="sale-wizard-field" style={{ color: "#174ab0" }}>
                    Dollar kursi · 1 USD necha won?
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={paidFxRate}
                      placeholder={lastFx}
                      onChange={(e) => setPaidFxRate(e.target.value)}
                    />
                  </label>
                  {lastFx && paidFxRate !== lastFx ? (
                    <Button variant="tinted" size="s" onClick={() => setPaidFxRate(lastFx)}>
                      Oxirgi kurs · ₩{Number(lastFx).toLocaleString("en-US")}
                    </Button>
                  ) : null}
                  <div className="sales-kv-row" style={{ padding: "4px 0", borderBottom: 0 }}>
                    <span>{paidCurrency === "USD" ? "Won hisobida" : "USD hisobida"}</span>
                    <strong>
                      {paidCurrency === "USD"
                        ? paidKrwPreview > 0
                          ? won(paidKrwPreview)
                          : "—"
                        : paidUsdCents > 0
                          ? usd(paidUsdCents)
                          : "—"}
                    </strong>
                  </div>
                </div>
              ) : null}

              <div className="sales-kv-row is-total">
                <span>Qoldiq</span>
                <strong style={{ color: afterBalanceCents <= 0 ? "#087759" : "var(--ink)" }}>
                  {balanceText(afterBalanceCents)}
                </strong>
              </div>

              <Button disabled={busy} onClick={() => void commitSale()}>
                {busy ? "Saqlanmoqda…" : "Sotuvni tasdiqlash"}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
