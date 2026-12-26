import { useEffect, useState, type ReactNode } from "react";

import { action as runAction, api, newRequestId } from "../api";
import { FormSheet } from "../components/FormSheet";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { idText, isRec, num, recs, showToast, str, today, type Rec } from "../components/SheetForm";
import { Button } from "../components/ui";
import { formatDate, messageOf, usd, won } from "../format";

type Cur = "USD" | "UZS" | "KRW";
const CURS: Cur[] = ["USD", "UZS", "KRW"];
const SOURCE_LABEL: Record<string, string> = { kassa: "Kassa", bank: "Bank", personal: "Shaxsiy pul" };
const PLACE_OPTIONS = [
  { value: "kassa", label: "Kassa" },
  { value: "bank", label: "Bank" },
];
const SOURCE_OPTIONS = [...PLACE_OPTIONS, { value: "personal", label: "Shaxsiy pul" }];
const CUR_OPTIONS = CURS.map((cur) => ({ value: cur, label: cur }));

type Field = {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "select" | "textarea" | "photo";
  value?: string | number;
  placeholder?: string;
  options?: { value: string; label: string }[];
  optional?: boolean;
  /** Label that depends on other answers, for example the money owner for personal money. */
  labelOf?: (values: Values) => string;
};
type Values = Record<string, string>;
type Built = { cmd: string; args: unknown[] };
type Pending = {
  cmd: string;
  title: string;
  fields: Field[];
  hint?: ReactNode;
  /** Note shown under the fields, depending on the answers. */
  noteOf?: (values: Values) => string;
  build: (values: Values) => unknown[] | Built | string;
};

function specs(row: Rec): string {
  return ["cpu", "gpu", "ram", "ssd", "display"].map((key) => str(row[key])).filter(Boolean).join(" · ");
}

function decimal(value: string): number | null {
  const parsed = Number(String(value ?? "").replace(",", ".").replace(/\s/g, ""));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Shrink a receipt photo so it fits the request limit. */
async function compressPhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("JPG, PNG yoki WebP tanlang.");
  const bitmap = await createImageBitmap(file);
  let side = 1100;
  let quality = 0.75;
  for (let attempt = 0; attempt < 10; attempt++) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= 27000) return url;
    if (quality > 0.45) quality -= 0.1;
    else side = Math.round(side * 0.75);
  }
  throw new Error("Chek rasmi juda katta. Kichikroq rasm tanlang.");
}

function ShopSheet({ pending, onClose, onDone }: { pending: Pending | null; onClose: () => void; onDone: () => void }) {
  const [values, setValues] = useState<Values>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ids, setIds] = useState<{ id: string; key: string }>({ id: "", key: "" });
  const signature = pending ? pending.cmd + pending.title : "";

  useEffect(() => {
    if (!pending) return;
    setError(null);
    setIds({ id: newRequestId(), key: "" });
    setValues(Object.fromEntries(pending.fields.map((field) => [
      field.name,
      field.value != null ? String(field.value) : field.type === "select" ? field.options?.[0]?.value ?? "" : "",
    ])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const set = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));

  const submit = async () => {
    if (!pending || busy) return;
    const missing = pending.fields.find((field) => !field.optional && field.type !== "photo" && !(values[field.name] ?? "").trim());
    if (missing) {
      setError("Hamma maydonni to‘ldiring.");
      return;
    }
    const built = pending.build(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])));
    if (typeof built === "string") {
      setError(built);
      return;
    }
    const cmd = Array.isArray(built) ? pending.cmd : built.cmd;
    const args = Array.isArray(built) ? built : built.args;
    const key = JSON.stringify([cmd, args]);
    const requestId = ids.key && ids.key !== key ? newRequestId() : ids.id;
    setIds({ id: requestId, key });
    setBusy(true);
    setError(null);
    try {
      await runAction(cmd, args, requestId);
      showToast("✓ Saqlandi");
      onDone();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormSheet open={pending !== null} title={pending?.title ?? ""} busy={busy} onClose={onClose} onSubmit={() => void submit()}>
      {pending?.hint ? <p className="sheet-hint">{pending.hint}</p> : null}
      {(pending?.fields ?? []).map((field) => (
        <label key={field.name} className="field">
          <span className="field-label">{field.labelOf ? field.labelOf(values) : field.label}</span>
          {field.type === "select" ? (
            <select className="input" value={values[field.name] ?? ""} onChange={(event) => set(field.name, event.target.value)}>
              {(field.options ?? []).map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          ) : field.type === "textarea" ? (
            <textarea className="input" rows={3} value={values[field.name] ?? ""} placeholder={field.placeholder} onChange={(event) => set(field.name, event.target.value)} />
          ) : field.type === "photo" ? (
            <>
              <input
                className="input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) {
                    set(field.name, "");
                    return;
                  }
                  compressPhoto(file).then((url) => set(field.name, url)).catch((photoError: unknown) => setError(messageOf(photoError)));
                }}
              />
              {values[field.name] ? <img className="shop-photo" alt="Chek rasmi" src={values[field.name]} /> : null}
            </>
          ) : (
            <input
              className="input"
              type={field.type ?? "text"}
              inputMode={field.type === "number" ? "decimal" : undefined}
              value={values[field.name] ?? ""}
              placeholder={field.placeholder}
              onChange={(event) => set(field.name, event.target.value)}
            />
          )}
        </label>
      ))}
      {pending?.noteOf && pending.noteOf(values) ? <p className="sheet-hint">{pending.noteOf(values)}</p> : null}
      {error ? <p className="field-error" role="alert">{error}</p> : null}
    </FormSheet>
  );
}

/* ---------- Currency conversion with stored rates only ---------- */

type Money = { usd: number | null; uzs: number | null; krw: number | null };

function pick(money: Money, cur: Cur): number | null {
  return cur === "USD" ? money.usd : cur === "UZS" ? money.uzs : money.krw;
}

function positive(value: unknown): number | null {
  const parsed = Number(str(value) || (typeof value === "number" ? value : ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Sale revenue: price is stored in USD; KRW is the actual receipt when entered, otherwise USD × stored rate. */
function saleMoney(sale: Rec): Money {
  const dollars = (num(sale.qty) * num(sale.price)) / 100;
  const rate = positive(sale.fx_krw);
  const uzsRate = positive(sale.fx_uzs);
  const krw = sale.won != null ? num(sale.won) : rate ? Math.round(dollars * rate) : null;
  return { usd: dollars, uzs: uzsRate ? Math.round(dollars * uzsRate) : null, krw };
}

function expenseMoney(expense: Rec): Money {
  const krw = num(expense.amount);
  const currency = str(expense.currency) || "KRW";
  const minor = num(expense.amount_minor);
  const rate = positive(expense.fx_krw);
  const uzsRate = positive(expense.fx_uzs);
  const dollars = currency === "USD" ? minor / 100 : rate ? krw / rate : null;
  const uzs = currency === "UZS" ? minor : uzsRate && dollars != null ? Math.round(dollars * uzsRate) : null;
  return { usd: dollars, uzs, krw };
}

function sumMoney(items: Money[], cur: Cur): number | null {
  let total = 0;
  for (const item of items) {
    const value = pick(item, cur);
    if (value == null) return null;
    total += value;
  }
  return total;
}

function fmt(value: number | null, cur: Cur): string {
  if (value == null) return "Kurs kiritilmagan";
  if (cur === "USD") return "$" + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (cur === "UZS") return Math.round(value).toLocaleString("en-US") + " so‘m";
  return won(Math.round(value));
}

/** Dollar amount already in dollars, not cents. */
function dollars(value: number): string {
  return "$" + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function nativeAmount(minor: number, currency: string): string {
  if (currency === "USD") return usd(minor);
  if (currency === "UZS") return minor.toLocaleString("en-US") + " so‘m";
  return won(minor);
}

function warrantyState(sale: Rec, todayIso: string): { label: string; tone: string } {
  const months = num(sale.warranty_months);
  const end = str(sale.warranty_end);
  if (!months) return { label: "Kafolatsiz", tone: "" };
  if (end && end < todayIso) return { label: "Tugagan", tone: "sales-pill--red" };
  if (end && (Date.parse(end) - Date.parse(todayIso)) / 86400000 <= 30) return { label: "30 kun yoki kam", tone: "sales-pill--amber" };
  return { label: "Faol", tone: "sales-pill--green" };
}

async function downloadReceipt(saleId: string, number: string) {
  const result = await api<{ pdf: string; number: string }>("shop_receipt", { sale: saleId });
  const binary = atob(result.pdf);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (result.number || number || "chek") + "-Kafolat.pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

type Tab = "home" | "stock" | "expenses" | "cash" | "report" | "warranty";

export function ShopView({ data, role, rights }: { data: unknown; role: string; rights: string[] }) {
  const shop: Rec = data && typeof data === "object" ? (data as Rec) : {};
  const desk: Rec = isRec(shop.desk) ? shop.desk : {};
  const stock = recs(shop.stock);
  const sales = recs(shop.sales);
  const debts = recs(shop.company_debts);
  const credit = recs(shop.credit_customers);
  const available = recs(shop.available);
  const deskSales = recs(desk.sales);
  const expenses = recs(desk.expenses);
  const repayments = recs(desk.repayments);
  const counts = recs(desk.counts);
  const categories = Array.isArray(desk.categories) ? desk.categories.map(str).filter(Boolean) : [];
  const balances = isRec(desk.balances) ? desk.balances : null;
  const todayIso = str(desk.today) || today();
  const owner = role === "admin" || role === "business";
  // Same rule as renderShop(): admin/business, or an operations worker with shop_manage.
  const admin = owner || shop.can_manage === true || rights.includes("shop_manage");
  const canSell = admin || role === "manager";

  const [tab, setTab] = useState<Tab>(() => {
    const saved = sessionStorage.getItem("doda-shop-tab");
    return saved === "stock" || saved === "expenses" || saved === "cash" || saved === "report" || saved === "warranty" ? saved : "home";
  });
  const [cur, setCur] = useState<Cur>(() => {
    const saved = sessionStorage.getItem("doda-shop-cur");
    return saved === "UZS" || saved === "KRW" ? saved : "USD";
  });
  const [pending, setPending] = useState<Pending | null>(null);
  const [query, setQuery] = useState("");
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pickedDebts, setPickedDebts] = useState<string[]>([]);
  const open = (next: Pending) => setPending(next);
  const go = (next: Tab) => {
    sessionStorage.setItem("doda-shop-tab", next);
    setTab(next);
    window.scrollTo(0, 0);
  };
  const chooseCur = (next: Cur) => {
    sessionStorage.setItem("doda-shop-cur", next);
    setCur(next);
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "home", label: "Do‘kon" },
    { id: "stock", label: "Ombor" },
    ...(admin ? [{ id: "expenses" as Tab, label: "Xarajatlar" }, { id: "cash" as Tab, label: "Kassa" }, { id: "report" as Tab, label: "Hisobot" }] : []),
    { id: "warranty", label: "Kafolat" },
  ];
  const active: Tab = tabs.some((item) => item.id === tab) ? tab : "home";

  const creditSaleIds = new Set(credit.flatMap((customer) => recs(customer.sales).map((sale) => idText(sale.id))));
  const creditNames = new Map<string, string>();
  credit.forEach((customer) => recs(customer.sales).forEach((sale) => creditNames.set(idText(sale.id), str(customer.name))));
  const stockLeft = stock.reduce((sum, item) => sum + num(item.available), 0);
  const creditDebt = credit.reduce((sum, customer) => sum + num(customer.balance), 0);
  const inStock = stock.filter((item) => num(item.available) > 0);
  // Total USD cost of what is still in the shop. Null when any row has no recorded exchange rate.
  const stockCostUsd = inStock.some((item) => item.left_cost_usd == null)
    ? null
    : Math.round(inStock.reduce((sum, item) => sum + num(item.left_cost_usd), 0) * 100) / 100;
  const ownerDebts = expenses.filter((expense) => str(expense.source) === "personal" && num(expense.owner_due_minor) > 0);

  /* ---------- Forms kept from our shop ---------- */

  const transfer = () => open({
    cmd: "shop_transfer",
    title: "Tannarxda do‘konga berish",
    fields: [
      { name: "lot", label: "Mahsulot", type: "select", options: available.map((item) => ({ value: idText(item.id), label: str(item.model) + " · " + str(item.company_name) + " · " + num(item.available) + " dona" })) },
      { name: "qty", label: "Soni", type: "number", value: 1 },
      { name: "date", label: "Sana", type: "date", value: todayIso },
    ],
    // [lot, qty, date]
    build: (v) => [v.lot, v.qty, v.date],
  });

  const exchange = (sale: Rec) => open({
    cmd: "shop_exchange",
    title: "Haqiqiy KRW tushumi · " + str(sale.model),
    fields: [
      { name: "won", label: "KRW", type: "number" },
      { name: "date", label: "Sana", type: "date", value: todayIso },
    ],
    // [sale, KRW, date]
    build: (v) => [idText(sale.id), v.won, v.date],
  });

  const creditPay = (sale: Rec) => open({
    cmd: "shop_credit_pay_full",
    title: "Do‘kon qarzini to‘lash · " + str(sale.model),
    fields: [
      { name: "amount", label: "USD summa", type: "number", value: (num(sale.balance) / 100).toFixed(2) },
      { name: "won", label: "Haqiqiy KRW tushum", type: "number" },
      { name: "date", label: "Sana", type: "date", value: todayIso },
      { name: "destination", label: "Qayerga tushdi?", type: "select", options: PLACE_OPTIONS },
    ],
    // [sale, USD amount, KRW, date, destination]
    build: (v) => [idText(sale.id), v.amount, v.won, v.date, v.destination],
  });

  const companyPay = (company: Rec) => open({
    cmd: "shop_company_pay",
    title: "Do‘kon tannarx to‘lovi · " + str(company.name),
    fields: [
      { name: "amount", label: "Summa KRW", type: "number", value: num(company.balance) },
      { name: "date", label: "Sana", type: "date", value: todayIso },
      { name: "note", label: "Izoh" },
    ],
    // [company, amount KRW, date, note]
    build: (v) => [idText(company.id), v.amount, v.date, v.note],
  });

  /* ---------- Sale with serials, warranty and destination ---------- */

  const sell = (item?: Rec, creditMode?: boolean) => {
    if (!inStock.length) {
      showToast("Do‘konda mahsulot yo‘q.");
      return;
    }
    const mode: Field = item
      ? { name: "mode", label: "To‘lov", type: "select", options: creditMode ? [{ value: "credit", label: "Qarzga" }] : [{ value: "cash", label: "Naqd" }] }
      : { name: "mode", label: "To‘lov", type: "select", options: [{ value: "cash", label: "Naqd" }, { value: "credit", label: "Qarzga" }] };
    open({
      cmd: "shop_sell_full",
      title: item ? "Sotuv · " + str(item.model) : "Yangi sotuv",
      hint: "Narx dollarda kiritiladi. Serial ixtiyoriy, lekin yozilsa har dona uchun bittadan.",
      fields: [
        item
          ? { name: "stock", label: "Mahsulot", type: "select", options: [{ value: idText(item.id), label: str(item.model) + " · " + num(item.available) + " dona" }] }
          : { name: "stock", label: "Mahsulot", type: "select", options: inStock.map((row) => ({ value: idText(row.id), label: str(row.model) + " · " + num(row.available) + " dona" })) },
        mode,
        { name: "qty", label: "Soni", type: "number", value: 1 },
        { name: "price", label: "Dona narxi USD", type: "number" },
        { name: "name", label: "Qarzga sotuvda mijoz ismi", optional: true },
        admin
          ? { name: "rate", label: "Haqiqiy KRW/USD kursi (0 = keyin)", type: "number", value: 0, optional: true }
          : { name: "rate", label: "Kurs", type: "select", options: [{ value: "0", label: "Keyin administrator kiritadi" }] },
        { name: "currency", label: "Tushum valyutasi", type: "select", options: CUR_OPTIONS },
        { name: "fx_uzs", label: "1 USD · UZS (so‘mda tushsa)", type: "number", optional: true },
        { name: "destination", label: "Qayerga tushdi?", type: "select", options: PLACE_OPTIONS },
        { name: "buyer", label: "Mijoz", optional: true },
        { name: "phone", label: "Telefon", optional: true, placeholder: "+998" },
        { name: "seller", label: "Sotuvchi", optional: true },
        { name: "months", label: "Kafolat, oy (0 = kafolatsiz)", type: "number", value: 0, optional: true },
        { name: "serials", label: "Serial raqamlar (har qatorga bitta)", type: "textarea", optional: true },
        { name: "date", label: "Sana", type: "date", value: todayIso },
      ],
      build: (v) => {
        const credit = v.mode === "credit";
        if (credit && !v.name && !v.buyer) return "Qarzga sotuvda mijoz ismini yozing.";
        const currency = v.currency || "USD";
        if (currency === "UZS" && !(Number(v.fx_uzs) > 0)) return "So‘m kursi (1 USD · UZS) kiriting.";
        const rate = admin ? v.rate || "0" : "0";
        const common = [currency, v.fx_uzs || "", v.destination || "kassa", v.buyer || "", v.phone || "", v.seller || "", v.months || "0", v.serials || ""];
        // Credit: [stock, qty, price USD, date, name, currency, fx UZS, destination, buyer, phone, seller, months, serials]
        // Cash: [stock, qty, price USD, rate, date, currency, fx UZS, destination, buyer, phone, seller, months, serials]
        return credit
          ? { cmd: "shop_credit_sell_full", args: [v.stock, v.qty, v.price, "0", v.date, v.name || v.buyer, ...common] }
          : [v.stock, v.qty, v.price, rate, v.date, ...common];
      },
    });
  };

  // The command depends on the chosen mode, so submit through a wrapper that picks the command.
  const openSell = (item?: Rec, creditMode?: boolean) => {
    sell(item, creditMode);
  };

  const expense = () => open({
    cmd: "shop_expense_full",
    title: "Yangi xarajat",
    fields: [
      { name: "category", label: "Kategoriya", type: "select", options: (categories.length ? categories : ["Boshqa"]).map((name) => ({ value: name, label: name })) },
      { name: "amount", label: "Summa", type: "number" },
      { name: "currency", label: "Valyuta", type: "select", options: [{ value: "KRW", label: "KRW" }, { value: "USD", label: "USD" }, { value: "UZS", label: "UZS" }] },
      { name: "fx_krw", label: "1 USD · KRW", type: "number", optional: true },
      { name: "fx_uzs", label: "1 USD · UZS", type: "number", optional: true },
      { name: "source", label: "Pul manbasi", type: "select", options: SOURCE_OPTIONS },
      {
        name: "person",
        label: "Kim xarajat qildi",
        labelOf: (values) => (values.source === "personal" ? "Pul egasi" : "Kim xarajat qildi"),
        optional: true,
      },
      { name: "date", label: "Sana", type: "date", value: todayIso },
      { name: "note", label: "Izoh", optional: true },
      { name: "photo", label: "Chek rasmi · ixtiyoriy", type: "photo", optional: true },
    ],
    noteOf: (values) => (values.source === "personal" ? "Kassa o‘zgarmaydi. Pul egasiga qaytariladigan qarz yoziladi." : ""),
    // [amount, date, note, category, person, source, currency, fx 1 USD = KRW, fx 1 USD = UZS, photo]
    build: (v) => {
      const amount = decimal(v.amount);
      if (!amount) return "Summani to‘g‘ri kiriting.";
      if (v.source === "personal" && !v.person) return "Pul egasini yozing.";
      if (v.currency !== "KRW" && !(Number(v.fx_krw) > 0)) return "1 USD · KRW kursini kiriting.";
      if (v.currency === "UZS" && !(Number(v.fx_uzs) > 0)) return "1 USD · UZS kursini kiriting.";
      return [v.amount, v.date, v.note || "", v.category || "Boshqa", v.person || "", v.source || "kassa", v.currency || "KRW", v.fx_krw || "", v.fx_uzs || "", v.photo || ""];
    },
  });

  const repay = (items: Rec[]) => {
    if (!items.length) return;
    const currency = str(items[0].currency) || "KRW";
    const due = items.reduce((sum, item) => sum + num(item.owner_due_minor), 0);
    const list = items.map((item) => str(item.category) + " " + nativeAmount(num(item.owner_due_minor), currency)).join(", ");
    open({
      cmd: "shop_owner_repay",
      title: "Pulni qaytarish · " + (str(items[0].person) || "Pul egasi"),
      hint: (items.length > 1 ? "Tanlangan " + items.length + " ta qarz bitta to‘lovda qaytariladi: " + list + ". " : "")
        + "Qaytarish avvalgi xarajatni takrorlamaydi. Qisman qaytarish mumkin: kamroq summa eski qarzdan boshlab yopiladi.",
      fields: [
        { name: "amount", label: "Qaytariladigan summa · " + currency + " (qoldiq " + nativeAmount(due, currency) + ")", type: "number", value: currency === "USD" ? (due / 100).toFixed(2) : due },
        { name: "source", label: "Qayerdan qaytariladi?", type: "select", options: PLACE_OPTIONS },
        { name: "date", label: "Sana", type: "date", value: todayIso },
      ],
      // [expense ids separated by commas, amount in the expense currency, date, source]
      build: (v) => [items.map((item) => idText(item.id)).join(","), v.amount, v.date, v.source || "kassa"],
    });
  };

  const countCash = () => open({
    cmd: "shop_cash_count",
    title: "Kassani sanash",
    hint: "Har bir valyutani alohida sanang. Farq tarixda saqlanadi, qoldiq o‘zgarmaydi.",
    fields: [
      { name: "place", label: "Joy", type: "select", options: PLACE_OPTIONS },
      { name: "currency", label: "Valyuta", type: "select", options: CUR_OPTIONS },
      { name: "counted", label: "Sanalgan summa", type: "number" },
      { name: "date", label: "Sana", type: "date", value: todayIso },
    ],
    // [place, currency, counted, date]
    build: (v) => [v.place || "kassa", v.currency || "USD", v.counted, v.date],
  });

  /* ---------- Derived lists ---------- */

  type Op = { key: string; dt: string; title: string; sub: string; amount: string; sale?: Rec };
  const ops: Op[] = [];
  deskSales.forEach((sale) => {
    const creditName = creditNames.get(idText(sale.id));
    ops.push({
      key: "s" + idText(sale.id),
      dt: str(sale.dt),
      title: "Sotuv · " + str(sale.model) + " × " + num(sale.qty),
      sub: [creditName ? "Qarzga · " + creditName : str(sale.buyer) || "Naqd", str(sale.seller)].filter(Boolean).join(" · "),
      amount: fmt(pick(saleMoney(sale), cur), cur),
      sale,
    });
  });
  if (admin) {
    expenses.forEach((item) => ops.push({
      key: "e" + idText(item.id),
      dt: str(item.dt),
      title: "Xarajat · " + (str(item.category) || "Boshqa"),
      sub: [str(item.person), str(item.source) === "personal" && num(item.owner_due_minor) > 0 ? "Qaytarish kerak" : SOURCE_LABEL[str(item.source)] || "Kassa"].filter(Boolean).join(" · "),
      amount: "−" + fmt(pick(expenseMoney(item), cur), cur),
    }));
    repayments.forEach((item) => ops.push({
      key: "r" + idText(item.id),
      dt: str(item.dt),
      title: "Pul qaytarildi · " + (str(item.person) || "Pul egasi"),
      sub: SOURCE_LABEL[str(item.source)] || "Kassa",
      amount: nativeAmount(num(item.amount_minor), str(item.currency) || "KRW"),
    }));
    counts.forEach((item) => ops.push({
      key: "c" + idText(item.id),
      dt: str(item.dt),
      title: "Kassa sanog‘i · " + (SOURCE_LABEL[str(item.place)] || "Kassa"),
      sub: "Farq " + nativeAmount(num(item.diff), str(item.currency) || "KRW"),
      amount: nativeAmount(num(item.counted), str(item.currency) || "KRW"),
    }));
  }
  ops.sort((a, b) => b.dt.localeCompare(a.dt));

  const salesToday = deskSales.filter((sale) => str(sale.dt) === todayIso);
  const expensesToday = expenses.filter((item) => str(item.dt) === todayIso);
  const salesTodayTotal = sumMoney(salesToday.map(saleMoney), cur);
  const expensesTodayTotal = sumMoney(expensesToday.map(expenseMoney), cur);
  const profitTodayKrw = desk.profit_today_krw;

  const pdf = async (sale: Rec) => {
    setPdfBusy(idText(sale.id));
    setPdfError(null);
    try {
      await downloadReceipt(idText(sale.id), str(sale.no));
    } catch (error: unknown) {
      setPdfError(messageOf(error));
    } finally {
      setPdfBusy(null);
    }
  };

  const currencyBar = (
    <div className="shop-currency">
      <span className="row-sub">Hisobot valyutasi</span>
      <div className="segmented slim" role="tablist" aria-label="Hisobot valyutasi">
        {CURS.map((item) => (
          <button key={item} type="button" role="tab" aria-selected={item === cur} className={item === cur ? "segment is-active" : "segment"} onClick={() => chooseCur(item)}>
            {item}
          </button>
        ))}
      </div>
    </div>
  );

  const opList = (list: Op[], empty: string) => (
    <>
      {list.length === 0 ? <span className="row-sub">{empty}</span> : null}
      {list.map((op) => (
        <div key={op.key} className="sales-line shop-op">
          <div>
            <strong>{op.title}</strong>
            <span className="row-sub">{formatDate(op.dt)}{op.sub ? " · " + op.sub : ""}</span>
          </div>
          <span className="shop-op-amount">{op.amount}</span>
        </div>
      ))}
    </>
  );

  type DebtGroup = { key: string; person: string; currency: string; items: Rec[] };
  const debtGroups: DebtGroup[] = [];
  ownerDebts.forEach((item) => {
    const person = str(item.person).trim() || "Pul egasi";
    const currency = str(item.currency) || "KRW";
    const key = person.split(/\s+/).join(" ").toLocaleLowerCase() + "|" + currency;
    const group = debtGroups.find((entry) => entry.key === key);
    if (group) group.items.push(item);
    else debtGroups.push({ key, person, currency, items: [item] });
  });
  const toggleDebt = (id: string) => setPickedDebts((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  const ownerDebtCard = admin ? (
    <div className="card sales-card">
      <strong>Pul egalariga qaytarish · {ownerDebts.length}</strong>
      {ownerDebts.length === 0 ? <span className="row-sub">Qaytariladigan qarz yo‘q.</span> : null}
      {debtGroups.map((group) => {
        const picked = group.items.filter((item) => pickedDebts.includes(idText(item.id)));
        const groupTotal = group.items.reduce((sum, item) => sum + num(item.owner_due_minor), 0);
        const pickedTotal = picked.reduce((sum, item) => sum + num(item.owner_due_minor), 0);
        return (
          <div key={group.key} className="shop-debt-group">
            <div className="shop-kv"><strong>{group.person}</strong><span>{nativeAmount(groupTotal, group.currency)}</span></div>
            {group.items.map((item, index) => {
              const id = idText(item.id);
              return (
                <div key={id || index} className="sales-line shop-debt-line">
                  <label className="shop-debt-pick">
                    <input type="checkbox" checked={pickedDebts.includes(id)} onChange={() => toggleDebt(id)} />
                    <span>
                      <span>{str(item.category)} · {nativeAmount(num(item.owner_due_minor), group.currency)}</span>
                      <span className="row-sub">{formatDate(item.dt)}{num(item.repaid_minor) > 0 ? " · Qisman qaytarildi" : ""}</span>
                    </span>
                  </label>
                  <Button variant="tinted" size="s" onClick={() => repay([item])}>Qaytarish</Button>
                </div>
              );
            })}
            {group.items.length > 1 ? (
              <div className="goods-actions">
                <Button
                  size="s"
                  disabled={picked.length === 0}
                  onClick={() => repay([...picked].sort((a, b) => str(a.dt).localeCompare(str(b.dt))))}
                >
                  {picked.length ? "Tanlanganlarni qaytarish · " + nativeAmount(pickedTotal, group.currency) : "Tanlanganlarni qaytarish"}
                </Button>
                {picked.length < group.items.length ? (
                  <Button variant="plain" size="s" onClick={() => setPickedDebts((current) => [...new Set([...current, ...group.items.map((item) => idText(item.id))])])}>Hammasini tanlash</Button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  ) : null;

  const balanceCard = (place: "kassa" | "bank") => {
    const row = balances && isRec(balances[place]) ? (balances[place] as Rec) : {};
    return (
      <div className="card sales-card">
        <strong>{place === "kassa" ? "Naqd kassa" : "Bank hisobi"}</strong>
        {CURS.map((item) => (
          <div key={item} className="shop-kv"><span>{item}</span><strong>{nativeAmount(num(row[item]), item)}</strong></div>
        ))}
      </div>
    );
  };

  const saleDetails = (sale: Rec) => (
    <>
      <span>{formatDate(sale.dt)} · {str(sale.model)} · {num(sale.qty)} × {usd(num(sale.price))}</span>
      <span className="row-sub">
        {str(sale.no)}
        {creditNames.has(idText(sale.id)) ? " · Qarzga · " + creditNames.get(idText(sale.id)) : str(sale.buyer) ? " · " + str(sale.buyer) : ""}
        {str(sale.destination) ? " · " + (SOURCE_LABEL[str(sale.destination)] || "") : ""}
      </span>
      {sale.serials && Array.isArray(sale.serials) && sale.serials.length ? <span className="row-sub">Serial: {sale.serials.map(str).join(", ")}</span> : null}
      {admin ? (
        <span className="row-sub">
          {sale.won == null ? "Kurs kiritilmagan" : won(num(sale.won)) + (sale.profit != null ? " · Natija " + won(num(sale.profit)) : "")}
        </span>
      ) : null}
    </>
  );

  const deskById = new Map(deskSales.map((sale) => [idText(sale.id), sale]));

  return (
    <>
      <div className="shop-tabs">
        <SegmentedTabs tabs={tabs} active={active} onSelect={(id) => go(id as Tab)} />
      </div>

      {active === "home" ? (
        <>
          <div className="card sales-card">
            <strong>Do‘konning alohida hisobi</strong>
            {admin ? (
              <>
                <span>Foyda / zarar: <strong>{shop.profit == null ? "Kurs kiritilishi kerak" : won(num(shop.profit))}</strong></span>
                <span className="row-sub">Koreya eksport foydasiga qo‘shilmaydi.</span>
              </>
            ) : <span className="row-sub">Mahsulot va sotuvlar</span>}
            <span className="row-sub">Do‘kon ombori: {stockLeft} dona</span>
          </div>
          {currencyBar}
          <div className="shop-kpis">
            <div className="card shop-kpi is-dark"><span>Bugungi savdo</span><strong>{fmt(salesTodayTotal, cur)}</strong></div>
            {admin ? <div className="card shop-kpi"><span>Bugungi xarajat</span><strong>{fmt(expensesTodayTotal, cur)}</strong></div> : null}
            {admin ? (
              <div className="card shop-kpi">
                <span>Bugungi foyda</span>
                <strong>{profitTodayKrw == null ? "Kurs kiritilishi kerak" : cur === "KRW" ? won(num(profitTodayKrw)) : fmt(profitIn(num(profitTodayKrw), salesToday, expensesToday, cur), cur)}</strong>
              </div>
            ) : null}
          </div>
          <div className="card sales-card">
            <strong>Tezkor amallar</strong>
            <div className="shop-quick">
              {canSell ? <Button onClick={() => openSell()}>Sotuv</Button> : null}
              {admin ? <Button variant="tinted" onClick={expense}>Xarajat</Button> : null}
              {admin && available.length ? <Button variant="tinted" onClick={transfer}>Ombordan berish</Button> : null}
              <Button variant="tinted" onClick={() => go("warranty")}>Kafolat</Button>
              {admin ? <Button variant="tinted" onClick={() => go("cash")}>Kassa</Button> : null}
              <Button variant="tinted" onClick={() => go("stock")}>Ombor</Button>
            </div>
          </div>
          <div className="card sales-card">
            <div className="shop-kv"><strong>Oxirgi amallar</strong>{admin ? <Button variant="plain" size="s" onClick={() => go("report")}>Hammasi →</Button> : null}</div>
            {opList(ops.slice(0, 6), "Hozircha yozuv yo‘q.")}
          </div>
          {ownerDebtCard}
          {admin && balances ? balanceCard("kassa") : null}
        </>
      ) : null}

      {active === "stock" ? (
        <>
          {admin ? (
            <div className="goods-actions">
              {available.length ? <Button onClick={transfer}>+ Ombordan do‘konga berish</Button> : null}
            </div>
          ) : null}
          <div className="card sales-card">
            <strong>Mahsulotlar</strong>
            <div className="shop-kv"><span>Jami</span><strong>{stockLeft} dona</strong></div>
            {admin ? (
              <div className="shop-kv">
                <span>Tannarx</span>
                <strong>{stockCostUsd == null ? "Kurs kiritilmagan" : dollars(stockCostUsd)}</strong>
              </div>
            ) : null}
          </div>
          <div className="card sales-card">
            <strong>Do‘kon ombori · {stockLeft} dona</strong>
            {inStock.length === 0 ? <span className="row-sub">Do‘konda mahsulot yo‘q. Mahsulot faqat ombordan beriladi.</span> : null}
            {inStock.map((item, index) => (
              <div key={idText(item.id) || index} className="sales-line">
                <strong>{str(item.model)}</strong>
                <span className="row-sub">{formatDate(item.dt)} · {num(item.available)} / {num(item.qty)} dona</span>
                <span className="row-sub">
                  {admin && item.cost != null ? (item.unit_cost_usd != null ? "Tannarx " + dollars(num(item.unit_cost_usd)) : "Tannarx: kurs kiritilmagan") + " · " : ""}
                  {item.sale_price_usd != null ? "Sotuv " + dollars(num(item.sale_price_usd)) : "Sotuv narxi yo‘q"}
                </span>
                {admin && item.cost != null ? <span className="row-sub">Tannarx jami {won(num(item.cost))}</span> : null}
                {admin && num(item.cargo_krw) > 0 ? (
                  <span className="row-sub">
                    Kargo {won(num(item.cargo_krw))} · Jami {won(num(item.cost) + num(item.cargo_krw))}
                    {str(item.fx_rate) ? " · Kurs " + str(item.fx_rate) : ""}
                  </span>
                ) : null}
                {specs(item) ? <span className="row-sub">{specs(item)}</span> : null}
                {canSell ? (
                  <div className="goods-actions">
                    <Button variant="tinted" size="s" onClick={() => openSell(item, false)}>Naqd sotuv</Button>
                    <Button size="s" onClick={() => openSell(item, true)}>Qarzga sotuv</Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          {admin && available.length ? (
            <details className="card sales-card">
              <summary>Omborda do‘konga berish uchun · {available.length}</summary>
              {available.map((item, index) => (
                <div key={idText(item.id) || index} className="sales-line">
                  <span>{str(item.model)} · {str(item.company_name)}</span>
                  <span className="row-sub">{num(item.available)} dona{specs(item) ? " · " + specs(item) : ""}</span>
                </div>
              ))}
            </details>
          ) : null}

          <details className="card sales-card" open>
            <summary>Do‘kon mijozlari · {usd(creditDebt)} qarz</summary>
            {credit.length === 0 ? <span className="row-sub">Qarzga sotuvlar yo‘q.</span> : null}
            {credit.map((customer, index) => (
              <details key={idText(customer.id) || index} className="sales-line">
                <summary>{str(customer.name)} · {usd(num(customer.balance))}</summary>
                <span className="row-sub">Jami {usd(num(customer.total))} · To‘langan {usd(num(customer.paid))}</span>
                {recs(customer.sales).map((sale, saleIndex) => (
                  <div key={idText(sale.id) || saleIndex} className="sales-line">
                    <strong>{str(sale.model)} · {num(sale.qty)} dona</strong>
                    <span className="row-sub">{formatDate(sale.dt)} · Qoldiq {usd(num(sale.balance))}</span>
                    {recs(sale.payments).map((payment, paymentIndex) => (
                      <span key={idText(payment.id) || paymentIndex} className="row-sub">
                        {formatDate(payment.dt)} · −{usd(num(payment.amount))}{admin && payment.won != null ? " · " + won(num(payment.won)) : ""}
                      </span>
                    ))}
                    {admin && num(sale.balance) > 0 ? <Button size="s" onClick={() => creditPay(sale)}>To‘lov kiritish</Button> : null}
                  </div>
                ))}
              </details>
            ))}
          </details>

          <details className="card sales-card">
            <summary>Do‘kon sotuvlari ({sales.length})</summary>
            {sales.length === 0 ? <span className="row-sub">Hozircha sotuvlar yo‘q.</span> : null}
            {sales.map((sale, index) => {
              const detail = deskById.get(idText(sale.id)) ?? sale;
              return (
                <div key={idText(sale.id) || index} className="sales-line">
                  {saleDetails({ ...detail, ...sale, no: detail.no, buyer: detail.buyer, destination: detail.destination, serials: detail.serials })}
                  {admin && sale.won == null && !creditSaleIds.has(idText(sale.id)) ? (
                    <Button variant="tinted" size="s" onClick={() => exchange(sale)}>Haqiqiy KRW tushumi</Button>
                  ) : null}
                  <Button variant="plain" size="s" disabled={pdfBusy === idText(sale.id)} onClick={() => void pdf(detail)}>PDF chek</Button>
                </div>
              );
            })}
          </details>
          {pdfError ? <p className="field-error" role="alert">{pdfError}</p> : null}

          {admin ? (
            <details className="card sales-card">
              <summary>Kompaniyalar bilan tannarx hisob-kitobi</summary>
              <span className="row-sub">Do‘kon olgan tannarx qarzi. To‘lov faqat qayd qilinadi, eksport foydasiga yoki bank limitiga ta’sir qilmaydi.</span>
              {debts.length === 0 ? <span className="row-sub">Qarz yo‘q.</span> : null}
              {debts.map((company, index) => (
                <div key={idText(company.id) || index} className="sales-line">
                  <strong>{str(company.name)}</strong>
                  <span className="row-sub">Berilgan: {won(num(company.owed))} · To‘langan: {won(num(company.paid))}</span>
                  <span>Qoldiq: <strong>{won(num(company.balance))}</strong></span>
                  {num(company.balance) > 0 ? <Button variant="tinted" size="s" onClick={() => companyPay(company)}>To‘lovni qayd qilish</Button> : null}
                  {recs(company.payments).map((payment, paymentIndex) => (
                    <span key={idText(payment.id) || paymentIndex} className="row-sub">{formatDate(payment.dt)} · {won(num(payment.amount))}{str(payment.note) ? " · " + str(payment.note) : ""}</span>
                  ))}
                </div>
              ))}
            </details>
          ) : null}
        </>
      ) : null}

      {active === "expenses" && admin ? (
        <>
          {currencyBar}
          <div className="goods-actions"><Button onClick={expense}>+ Yangi xarajat</Button></div>
          <div className="card sales-card">
            <div className="shop-kv"><strong>Barcha xarajatlar</strong><strong>{fmt(sumMoney(expenses.map(expenseMoney), cur), cur)}</strong></div>
            {expenses.length === 0 ? <span className="row-sub">Xarajatlar yo‘q.</span> : null}
            {expenses.map((item, index) => (
              <div key={idText(item.id) || index} className="sales-line">
                <strong>{str(item.category) || "Boshqa"} · {nativeAmount(num(item.amount_minor), str(item.currency) || "KRW")}</strong>
                <span className="row-sub">
                  {formatDate(item.dt)} · {SOURCE_LABEL[str(item.source)] || "Kassa"}{str(item.person) ? " · " + str(item.person) : ""}
                  {str(item.note) && str(item.note) !== str(item.category) ? " · " + str(item.note) : ""}
                </span>
                <span className="row-sub">
                  KRW {won(num(item.amount))}
                  {str(item.fx_krw) ? " · 1 USD = " + str(item.fx_krw) + " KRW" : ""}
                  {str(item.fx_uzs) ? " · 1 USD = " + str(item.fx_uzs) + " UZS" : ""}
                </span>
                {str(item.source) === "personal" ? (
                  <span className="row-sub">{num(item.owner_due_minor) > 0 ? "Qaytarish kerak: " + nativeAmount(num(item.owner_due_minor), str(item.currency) || "KRW") : "Qaytarildi"}</span>
                ) : null}
                {str(item.photo) ? <img className="shop-photo" alt="Chek rasmi" src={str(item.photo)} /> : null}
              </div>
            ))}
          </div>
          <CategoryReport expenses={expenses} cur={cur} />
          {ownerDebtCard}
        </>
      ) : null}

      {active === "cash" && admin ? (
        <>
          {balances ? balanceCard("kassa") : null}
          {balances ? balanceCard("bank") : null}
          <span className="row-sub">Qoldiqlar do‘konda qayd qilingan sotuv, to‘lov, xarajat va qaytarishlardan hisoblanadi.</span>
          {ownerDebtCard}
          <div className="card sales-card">
            <strong>Kassa tekshiruvi</strong>
            <span className="row-sub">Har bir valyutani alohida sanang. Farq tarixda saqlanadi, qoldiq o‘zgarmaydi.</span>
            <Button onClick={countCash}>Kassani sanash</Button>
            {counts.length === 0 ? <span className="row-sub">Sanoqlar yo‘q.</span> : null}
            {counts.slice(0, 10).map((item, index) => (
              <div key={idText(item.id) || index} className="sales-line">
                <span>{formatDate(item.dt)} · {SOURCE_LABEL[str(item.place)] || "Kassa"} · {str(item.currency)}</span>
                <span className="row-sub">
                  Sanalgan {nativeAmount(num(item.counted), str(item.currency))} · Kutilgan {nativeAmount(num(item.expected), str(item.currency))} · Farq {nativeAmount(num(item.diff), str(item.currency))}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {active === "report" && admin ? (
        <>
          {currencyBar}
          <div className="shop-kpis">
            <div className="card shop-kpi is-dark"><span>Bugungi savdo</span><strong>{fmt(salesTodayTotal, cur)}</strong></div>
            <div className="card shop-kpi"><span>Bugungi xarajat</span><strong>{fmt(expensesTodayTotal, cur)}</strong></div>
            <div className="card shop-kpi">
              <span>Bugungi foyda</span>
              <strong>{profitTodayKrw == null ? "Kurs kiritilishi kerak" : cur === "KRW" ? won(num(profitTodayKrw)) : fmt(profitIn(num(profitTodayKrw), salesToday, expensesToday, cur), cur)}</strong>
            </div>
          </div>
          <div className="card sales-card">
            <strong>Barcha amallar</strong>
            {opList(ops, "Hozircha yozuv yo‘q.")}
          </div>
          <CategoryReport expenses={expenses} cur={cur} />
          <div className="card sales-card">
            <strong>Saqlangan kurslar</strong>
            <span className="row-sub">Har amal o‘z kursida hisoblanadi. Kursi yozilmagan summa boshqa valyutada ko‘rsatilmaydi.</span>
            {storedRates(deskSales, expenses).length === 0 ? <span className="row-sub">Saqlangan kurs yo‘q.</span> : null}
            {storedRates(deskSales, expenses).map((line) => <span key={line} className="row-sub">{line}</span>)}
          </div>
        </>
      ) : null}

      {active === "warranty" ? (
        <>
          <div className="card sales-card">
            <div className="shop-kv"><strong>Serial bo‘yicha izlash</strong>{canSell ? <Button size="s" onClick={() => openSell()}>Sotuv</Button> : null}</div>
            <input className="input" type="search" placeholder="Serial, mijoz, model yoki chek" value={query} onChange={(event) => setQuery(event.target.value)} />
            {deskSales.filter((sale) => {
              const hay = [str(sale.model), str(sale.buyer), str(sale.phone), str(sale.no), creditNames.get(idText(sale.id)) ?? "", ...(Array.isArray(sale.serials) ? sale.serials.map(str) : [])].join(" ").toUpperCase();
              return hay.includes(query.trim().toUpperCase());
            }).map((sale, index) => {
              const state = warrantyState(sale, todayIso);
              return (
                <div key={idText(sale.id) || index} className="sales-line">
                  <div className="shop-kv">
                    <strong>{str(sale.buyer) || creditNames.get(idText(sale.id)) || "Mijoz"} · {str(sale.no)}</strong>
                    <span className={"sales-pill " + state.tone}>{state.label}</span>
                  </div>
                  <span className="row-sub">{str(sale.model)} × {num(sale.qty)} · {formatDate(sale.dt)}</span>
                  {Array.isArray(sale.serials) && sale.serials.length ? <span className="row-sub">Serial: {sale.serials.map(str).join(", ")}</span> : <span className="row-sub">Serial yozilmagan</span>}
                  <span className="row-sub">{num(sale.warranty_months) ? "Kafolat " + num(sale.warranty_months) + " oy · " + str(sale.warranty_end) : "Kafolatsiz"}</span>
                  <Button variant="tinted" size="s" disabled={pdfBusy === idText(sale.id)} onClick={() => void pdf(sale)}>PDF yuklash</Button>
                </div>
              );
            })}
            {deskSales.length === 0 ? <span className="row-sub">Hozircha sotuvlar yo‘q.</span> : null}
            {pdfError ? <p className="field-error" role="alert">{pdfError}</p> : null}
          </div>
        </>
      ) : null}

      <ShopSheet
        pending={pending}
        onClose={() => setPending(null)}
        onDone={() => window.location.reload()}
      />
    </>
  );
}

/** Convert today's KRW profit using only rates stored on today's shop operations. */
function profitIn(profitKrw: number, sales: Rec[], expenses: Rec[], cur: Cur): number | null {
  if (cur === "KRW") return profitKrw;
  const rates = new Set<string>();
  let uzs: string | null = null;
  for (const sale of sales) {
    const dollars = (num(sale.qty) * num(sale.price)) / 100;
    const rate = sale.won != null && dollars > 0 ? num(sale.won) / dollars : positive(sale.fx_krw);
    if (rate) rates.add(rate.toFixed(4));
    if (positive(sale.fx_uzs)) uzs = str(sale.fx_uzs);
  }
  for (const expense of expenses) {
    const rate = positive(expense.fx_krw);
    if (rate) rates.add(rate.toFixed(4));
    if (positive(expense.fx_uzs)) uzs = str(expense.fx_uzs);
  }
  if (rates.size === 0 && profitKrw === 0) return 0;
  if (rates.size !== 1) return null;
  const rate = Number([...rates][0]);
  const dollars = profitKrw / rate;
  if (cur === "USD") return dollars;
  return uzs ? dollars * Number(uzs) : null;
}

function storedRates(sales: Rec[], expenses: Rec[]): string[] {
  const lines = new Set<string>();
  for (const row of [...sales, ...expenses]) {
    if (str(row.fx_krw)) lines.add("1 USD = " + str(row.fx_krw) + " KRW");
    if (str(row.fx_uzs)) lines.add("1 USD = " + str(row.fx_uzs) + " UZS");
  }
  return [...lines].slice(0, 12);
}

function CategoryReport({ expenses, cur }: { expenses: Rec[]; cur: Cur }) {
  const groups = new Map<string, Rec[]>();
  expenses.forEach((item) => {
    const name = str(item.category) || "Boshqa";
    groups.set(name, [...(groups.get(name) ?? []), item]);
  });
  const total = sumMoney(expenses.map(expenseMoney), cur);
  return (
    <div className="card sales-card">
      <strong>Xarajatlar tarkibi</strong>
      {groups.size === 0 ? <span className="row-sub">Hozircha yozuv yo‘q.</span> : null}
      {[...groups.entries()].map(([name, items]) => {
        const value = sumMoney(items.map(expenseMoney), cur);
        const width = total && value != null && total > 0 ? Math.max(2, Math.round((value / total) * 100)) : 0;
        return (
          <div key={name} className="shop-cat">
            <div className="shop-kv"><span>{name}</span><strong>{fmt(value, cur)}</strong></div>
            <div className="shop-track"><div style={{ width: width + "%" }} /></div>
          </div>
        );
      })}
    </div>
  );
}
