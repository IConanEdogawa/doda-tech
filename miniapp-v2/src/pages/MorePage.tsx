import { PageHead } from "../components/PageHead";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { ROLE_LABEL, type Role, type Session } from "../access";
import { ActionSheet } from "../components/ActionSheet";
import { SearchBar } from "../components/SearchBar";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button, Field } from "../components/ui";
import { formatDate, messageOf, won } from "../format";
import { useSession } from "../session";
import { AddressesPage } from "./AddressesPage";
import { ReportPage } from "./ReportPage";
import "../more.css";

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === "object" && value !== null && !Array.isArray(value);
const recs = (value: unknown): Rec[] => (Array.isArray(value) ? value.filter(isRec) : []);
const str = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const on = (value: unknown): boolean => value === true || value === 1 || value === "1";
const numOrNull = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const usdAmount = (value: number) => "$" + value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function MorePage() {
  const session = useSession();
  const navigate = useNavigate();
  const { featureId } = useParams();
  const admin = session.role === "admin";
  const owner = admin || session.role === "business";
  if (featureId === "analytics") return <AnalyticsPage />;
  if (featureId === "staff" && admin) return <StaffPage />;
  if (featureId === "excel" && admin) return <ExcelPage />;
  if (featureId === "profile") return <ProfilePage />;
  if (featureId === "hisobot") return <ReportPage />;
  if (featureId === "manzillar") return <AddressesPage />;

  const items = [
    { id: "analytics", title: "Analitika", show: owner || session.role === "analytics" || session.rights.includes("analytics") },
    { id: "staff", title: "Xodimlar va ruxsatlar", show: admin },
    { id: "excel", title: "Excel", show: admin },
    { id: "hisobot", title: "Hisobot", show: canSeeReport(session) },
    { id: "profile", title: "Profil", show: true },
  ].filter((item) => item.show);
  return (
    <section className="section">
      <h2 className="section-title">Ko‘proq</h2>
      <ul className="list">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="row-card" onClick={() => navigate(`/koproq/${item.id}`)}>
              <span className="row-body"><span className="row-title">{item.title}</span></span>
              <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Moliyaviy hisobot has at least one card with real data for this session (see ReportPage). */
export function canSeeReport(session: Session): boolean {
  if (session.role === "admin" || session.role === "business") return true;
  if (session.role !== "operations") return false;
  return ["profit_read", "expenses", "sales_read"].some((right) => session.rights.includes(right));
}

/* ---------------- Analitika ---------------- */

type Stat = { min: number | null; max: number | null; latest: number | null };
type Group = { model: string; specs: string; buy: Stat; sell: Stat; records: Rec[] };

function statOf(value: unknown): Stat {
  const record = isRec(value) ? value : {};
  return { min: numOrNull(record.min), max: numOrNull(record.max), latest: numOrNull(record.latest) };
}

const PARAMS = [
  ["cpu", "CPU"],
  ["gpu", "GPU"],
  ["ram", "RAM"],
  ["ssd", "SSD"],
  ["display", "Ekran"],
] as const;

export function AnalyticsPage() {
  const [query, setQuery] = useState("");
  const [params, setParams] = useState<Record<string, string>>({});
  const [showParams, setShowParams] = useState(false);
  const [result, setResult] = useState<{ groups: Group[]; total: number; prompt: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const search = async (event?: FormEvent) => {
    event?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const filters: Record<string, string> = { q: query.trim() };
      for (const [key] of PARAMS) filters[key] = (params[key] ?? "").trim();
      const raw = await api<unknown>("analytics", { filters });
      const record = isRec(raw) ? raw : {};
      const groups = recs(record.groups).map((group) => ({
        model: str(group.model) || "Model noma’lum",
        specs: ["cpu", "gpu", "ram", "ssd", "display"].map((key) => str(group[key])).filter(Boolean).join(" · "),
        buy: statOf(group.buy),
        sell: statOf(group.sell),
        records: recs(group.records),
      }));
      setResult({ groups, total: numOrNull(record.total) ?? groups.length, prompt: record.prompt === true });
    } catch (searchError: unknown) {
      setError(messageOf(searchError));
    } finally {
      setLoading(false);
    }
  };
  return (
    <section className="section">
      <PageHead title="Analitika" back="/koproq" />
      <p className="note">Eski Excel va yangi xarid/sotuv narxlari. Tarixiy Excel ombor yoki qarzga qo‘shilmagan.</p>
      <form className="more-form" onSubmit={(event) => void search(event)}>
        <SearchBar value={query} onChange={setQuery} placeholder="Model yoki model kodi" />
        <button type="button" className="more-linkbtn" onClick={() => setShowParams((value) => !value)}>
          {showParams ? "Parametrlarni yashirish" : "Parametrlar bo‘yicha qidirish"}
        </button>
        {showParams ? (
          <div className="more-params">
            {PARAMS.map(([key, label]) => (
              <Field key={key} label={label} value={params[key] ?? ""} placeholder={key === "gpu" ? "RTX 4060" : key === "ram" ? "16GB" : ""} onChange={(event) => setParams((prev) => ({ ...prev, [key]: event.target.value }))} />
            ))}
          </div>
        ) : null}
        <Button type="submit" loading={loading}>Qidirish</Button>
      </form>
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => void search()} /> : result ? (
        result.prompt ? (
          <EmptyState title="Model yoki parametr kiriting." />
        ) : result.groups.length === 0 ? (
          <EmptyState title="Hech narsa topilmadi." description="Boshqa model yoki parametr bilan urinib ko‘ring." />
        ) : (
          <>
            <p className="row-sub">{result.total} ta konfiguratsiya{result.total > 40 ? " · Qidiruvni aniqlashtiring" : ""}</p>
            <ul className="list">
              {result.groups.map((group, index) => (
                <li key={index}><AnalyticsCard group={group} /></li>
              ))}
            </ul>
          </>
        )
      ) : <EmptyState title="Model yoki parametrlarni kiriting." description="Narx tarixi va qidiruv natijasi shu yerda ko‘rinadi." />}
    </section>
  );
}

function StatBlock({ title, stat, fmt }: { title: string; stat: Stat; fmt: (value: number) => string }) {
  return (
    <div className="more-stat">
      <span className="row-sub">{title}</span>
      <strong>{stat.latest === null ? "Oxirgi narx noma’lum" : "Oxirgi: " + fmt(stat.latest)}</strong>
      <span className="row-sub">{stat.min === null || stat.max === null ? "Narx yo‘q" : fmt(stat.min) + " – " + fmt(stat.max)}</span>
    </div>
  );
}

function AnalyticsCard({ group }: { group: Group }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card more-card">
      <strong>{group.model}</strong>
      {group.specs ? <span className="row-sub">{group.specs}</span> : null}
      <div className="more-stats">
        <StatBlock title="Xarid" stat={group.buy} fmt={won} />
        <StatBlock title="Sotuv" stat={group.sell} fmt={usdAmount} />
      </div>
      <button type="button" className="more-linkbtn" onClick={() => setOpen((value) => !value)}>
        {open ? "Narxlar tarixini yashirish" : `Narxlar tarixi (${group.records.length})`}
      </button>
      {open ? (
        <ul className="more-history">
          {group.records.map((record, index) => {
            const buy = numOrNull(record.buy_krw);
            const sell = numOrNull(record.sell_usd);
            const qty = numOrNull(record.qty);
            const details = [
              buy === null ? "" : "Xarid: " + won(buy),
              sell === null ? "" : "Sotuv: " + usdAmount(sell),
              qty === null ? "" : qty + " dona",
              str(record.store),
              str(record.customer),
              str(record.company),
            ].filter(Boolean);
            return (
              <li key={index} className="more-history-row">
                <span className="row-title">{[formatDate(record.date) || "Sana noma’lum", str(record.source)].filter(Boolean).join(" · ")}</span>
                <span className="row-sub">{details.join(" · ") || "Narx yo‘q"}</span>
                {str(record.note) ? <span className="row-sub">{str(record.note)}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/* ---------------- Xodimlar ---------------- */

const RIGHT_GROUPS: { title: string; items: [string, string][] }[] = [
  { title: "Yuklar va ombor", items: [["pickup", "Yuklarni ko‘rish"], ["pick", "Yukni olindi qilish"], ["stock", "Omborni ko‘rish"]] },
  { title: "Xaridlar", items: [["orders", "Xaridlar tarixini ko‘rish"], ["prices", "Xarid narxlarini ko‘rish"], ["product_edit", "Model va parametrni tahrirlash"], ["order_finance", "Xarid narxi, bekor qilish va refund"]] },
  { title: "Xarajatlar", items: [["expenses", "Xarajatlarni ko‘rish"], ["expense_add", "O‘z xarajatini kiritish"], ["expense_edit", "Xarajatni tahrirlash"], ["expense_reimburse", "Xodimga pul qaytarish"]] },
  { title: "Banklar", items: [["banks", "Bank qoldiqlarini ko‘rish"], ["bank_edit", "Bank va kartalarni qo‘shish / tahrirlash"], ["bank_pay", "Bank to‘lovi / pul tashlash"]] },
  { title: "Analitika", items: [["analytics", "Mahsulot analitikasi"]] },
  { title: "Mijozlar va do‘kon (barcha kompaniyalar)", items: [["sales_read", "Mijozlar va sotuvlarni ko‘rish"], ["sales_manage", "Sotuv, mijoz to‘lovi va tuzatish"], ["shop_read", "Do‘kon hisobini ko‘rish"], ["shop_manage", "Do‘kon hisobini boshqarish"]] },
  { title: "Moliyaviy natija", items: [["profit_read", "Kompaniya foyda / zararini ko‘rish"]] },
  { title: "To‘liq biznes boshqaruvi", items: [["business_all", "Barcha biznes bo‘limlari — ko‘rish va tahrirlash"]] },
];
const RIGHT_LABEL: Record<string, string> = Object.fromEntries(RIGHT_GROUPS.flatMap((group) => group.items));
/** Rights that apply to all companies (backend requires every company selected). */
const GLOBAL_RIGHTS = ["business_all", "sales_read", "sales_manage", "shop_read", "shop_manage"];
const ALL_RIGHTS = RIGHT_GROUPS.flatMap((group) => group.items.map(([key]) => key));
/** Base right that the backend adds automatically when a higher right is granted (operations.grant). */
const REQUIRES: Record<string, string[]> = {
  pick: ["pickup"],
  expense_add: ["expenses"],
  expense_edit: ["expenses"],
  expense_reimburse: ["expenses"],
  prices: ["orders"],
  product_edit: ["orders"],
  order_finance: ["orders", "prices"],
  bank_edit: ["banks"],
  bank_pay: ["banks"],
  sales_manage: ["sales_read"],
  shop_manage: ["shop_read"],
  business_all: ["analytics"],
};

/** Turn a right on (with its base rights) or off (with every right that depends on it). */
function withRight(current: string[], key: string, value: boolean): string[] {
  const next = new Set(current);
  if (value) {
    next.add(key);
    for (const base of REQUIRES[key] ?? []) next.add(base);
    // Full business access means every right; show them all switched on.
    if (key === "business_all") for (const right of ALL_RIGHTS) next.add(right);
    return ALL_RIGHTS.filter((right) => next.has(right));
  }
  next.delete(key);
  // Any single right switched off means the access is no longer the full business set.
  if (key !== "business_all") next.delete("business_all");
  let changed = true;
  while (changed) {
    changed = false;
    for (const [higher, bases] of Object.entries(REQUIRES)) {
      if (next.has(higher) && bases.some((base) => !next.has(base))) {
        next.delete(higher);
        changed = true;
      }
    }
  }
  return ALL_RIGHTS.filter((right) => next.has(right));
}

type Preset = { id: string; label: string; rights: string[]; allCompanies: boolean };
const PRESETS: Preset[] = [
  { id: "zero", label: "Zero Trust", rights: [], allCompanies: false },
  { id: "stock", label: "Omborchi", rights: ["pickup", "pick", "stock"], allCompanies: false },
  { id: "sales", label: "Sotuvchi", rights: ["sales_read", "sales_manage", "shop_read", "shop_manage"], allCompanies: true },
  { id: "business", label: "Boshqaruvchi", rights: ALL_RIGHTS, allCompanies: true },
];
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));

type Staff = { uid: string; name: string; enabled: boolean; companies: number[]; rights: string[] };
type Company = { id: number; name: string };

function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="more-switch-row">
      <span>{label}</span>
      <input type="checkbox" role="switch" className="more-switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function StaffPage() {
  const [tab, setTab] = useState<"staff" | "analytics" | "shop">("staff");
  return (
    <section className="section">
      <PageHead title="Xodimlar va ruxsatlar" back="/koproq" />
      <div className="segmented">
        {([
          ["staff", "Xodimlar"],
          ["analytics", "Analitika"],
          ["shop", "Do‘kon menejeri"],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" className={tab === id ? "segment is-active" : "segment"} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "staff" ? <OperationsStaff /> : tab === "analytics" ? <AnalyticsStaff /> : <ShopManagers />}
    </section>
  );
}

function OperationsStaff() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Staff | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const raw = await api<unknown>("operations_staff", { op: "list" });
      const record = isRec(raw) ? raw : {};
      setStaff(recs(record.staff).map((item) => ({
        uid: str(item.uid),
        name: str(item.name) || "Nomsiz",
        enabled: on(item.enabled),
        companies: Array.isArray(item.companies) ? item.companies.map(Number).filter(Number.isFinite) : [],
        rights: Array.isArray(item.rights) ? item.rights.filter((right): right is string => typeof right === "string") : [],
      })));
      setCompanies(recs(record.companies).filter((item) => typeof item.id === "number").map((item) => ({ id: item.id as number, name: str(item.name) })));
    } catch (loadError: unknown) {
      setError(messageOf(loadError));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (editing) {
    return (
      <StaffEditor
        staff={editing === "new" ? null : editing}
        companies={companies}
        onDone={(saved) => { setEditing(null); if (saved) { setNotice("✓ Saqlandi"); void load(); } }}
      />
    );
  }
  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  const companyName = (id: number) => companies.find((company) => company.id === id)?.name ?? "";
  return (
    <>
      {notice ? <p className="note">{notice}</p> : null}
      <Button onClick={() => { setNotice(null); setEditing("new"); }}>+ Yangi xodim</Button>
      {staff.length === 0 ? <EmptyState title="Hozircha xodim yo‘q." /> : (
        <ul className="list">
          {staff.map((person) => {
            const names = person.companies.map(companyName).filter(Boolean);
            const labels = person.rights.map((right) => RIGHT_LABEL[right]).filter(Boolean);
            return (
              <li key={person.uid}>
                <div className="card more-card">
                  <div className="more-card-head">
                    <strong>{person.name}</strong>
                    <span className={person.enabled ? "more-badge is-on" : "more-badge"}>{person.enabled ? "Faol" : "Yopilgan"}</span>
                  </div>
                  <span className="row-sub">
                    {person.rights.includes("business_all") ? "To‘liq biznes" : "Xodim"}
                    {" · "}
                    {names.length === 0 ? "Kompaniya tanlanmagan" : names.length === companies.length && companies.length > 0 ? "Barcha kompaniyalar" : names.join(", ")}
                  </span>
                  <div className="more-chips">
                    {labels.length ? labels.map((label) => <span key={label} className="more-chip">{label}</span>) : <span className="row-sub">Ruxsat berilmagan</span>}
                  </div>
                  <Button variant="tinted" size="s" onClick={() => { setNotice(null); setEditing(person); }}>Ruxsatlarni o‘zgartirish</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function StaffEditor({ staff, companies, onDone }: { staff: Staff | null; companies: Company[]; onDone: (saved: boolean) => void }) {
  const [code, setCode] = useState(staff?.uid ?? "");
  const [name, setName] = useState(staff?.name ?? "");
  const [enabled, setEnabled] = useState(staff ? staff.enabled : true);
  const [selected, setSelected] = useState<number[]>(staff?.companies ?? []);
  const [rights, setRights] = useState<string[]>(() => {
    const saved = staff?.rights ?? [];
    return saved.includes("business_all") ? [...ALL_RIGHTS] : saved;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allIds = companies.map((company) => company.id);

  const toggleRight = (key: string, value: boolean) => {
    const next = withRight(rights, key, value);
    setRights(next);
    if (value && GLOBAL_RIGHTS.includes(key)) setSelected(allIds);
  };
  const applyPreset = (preset: Preset) => {
    setRights(ALL_RIGHTS.filter((right) => preset.rights.includes(right)));
    if (preset.allCompanies) setSelected(allIds);
  };
  const activePreset = PRESETS.find((preset) => sameSet(preset.rights, rights));
  const save = async () => {
    if (!code.trim() || !name.trim()) { setError("Kod va ismni kiriting."); return; }
    setBusy(true);
    setError(null);
    try {
      await api("operations_staff", { op: "save", uid: code.trim(), name: name.trim(), enabled, companies: selected, rights });
      onDone(true);
    } catch (saveError: unknown) {
      setError(messageOf(saveError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card more-card">
      <strong>{staff ? staff.name : "Yangi xodim"}</strong>
      {staff ? null : (
        <>
          <Field label="Xodim kodi" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} />
          <p className="row-sub">Kodni xodim botda /myid buyrug‘i orqali oladi.</p>
        </>
      )}
      <Field label="Ism" value={name} onChange={(event) => setName(event.target.value)} />
      <Switch label="Faol" checked={enabled} onChange={setEnabled} />
      <div className="more-group">
        <div className="more-card-head">
          <span className="more-group-title">Kompaniyalar</span>
          <button type="button" className="more-linkbtn" onClick={() => setSelected(selected.length === allIds.length ? [] : allIds)}>
            {selected.length === allIds.length ? "Hammasini olib tashlash" : "Hammasini tanlash"}
          </button>
        </div>
        {companies.map((company) => (
          <Switch key={company.id} label={company.name} checked={selected.includes(company.id)} onChange={(value) => setSelected(value ? [...selected, company.id] : selected.filter((id) => id !== company.id))} />
        ))}
      </div>
      <div className="more-group">
        <div className="more-card-head">
          <span className="more-group-title">Tayyor to‘plamlar</span>
          <span className="row-sub">{activePreset ? activePreset.label : "Maxsus"}</span>
        </div>
        <div className="more-chips" role="group" aria-label="Tayyor to‘plamlar">
          {PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={activePreset?.id === preset.id ? "more-preset is-active" : "more-preset"}
              aria-pressed={activePreset?.id === preset.id}
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <span className="row-sub">To‘plamni tanlang, so‘ng istalgan ruxsatni alohida yoqing yoki o‘chiring.</span>
      </div>
      {RIGHT_GROUPS.map((group) => (
        <div key={group.title} className="more-group">
          <span className="more-group-title">{group.title}</span>
          {group.items.map(([key, label]) => (
            <Switch key={key} label={label} checked={rights.includes(key)} onChange={(value) => toggleRight(key, value)} />
          ))}
        </div>
      ))}
      <p className="row-sub">To‘liq biznes huquqi barcha kompaniyalarga tatbiq etiladi. Xodim ruxsatlari va Excel havolasi faqat egaga qoladi.</p>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      <div className="more-actions">
        <Button loading={busy} onClick={() => void save()}>Saqlash</Button>
        <Button variant="plain" disabled={busy} onClick={() => onDone(false)}>Bekor qilish</Button>
      </div>
    </div>
  );
}

type AnalyticsPerson = { uid: string; name: string; enabled: boolean; showCustomer: boolean };

function AnalyticsStaff() {
  const [people, setPeople] = useState<AnalyticsPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const raw = await api<unknown>("analytics_staff", { op: "list" });
      setPeople(recs(raw).map((item) => ({ uid: str(item.uid), name: str(item.name) || "Nomsiz", enabled: on(item.enabled), showCustomer: on(item.show_customer) })));
    } catch (loadError: unknown) {
      setError(messageOf(loadError));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (person: { uid: string; name: string; enabled: boolean; showCustomer: boolean }) => {
    setBusy(person.uid);
    setSaveError(null);
    try {
      await api("analytics_staff", { op: "save", uid: person.uid, name: person.name, enabled: person.enabled, show_customer: person.showCustomer });
      await load();
      return true;
    } catch (err: unknown) {
      setSaveError(messageOf(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const add = async () => {
    if (!code.trim() || !name.trim()) { setSaveError("Kod va ismni kiriting."); return; }
    if (await save({ uid: code.trim(), name: name.trim(), enabled: true, showCustomer: showNew })) {
      setAdding(false); setCode(""); setName(""); setShowNew(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  return (
    <>
      <p className="note">Faqat mahsulot analitikasini ko‘ra oladigan xodimlar.</p>
      {adding ? (
        <div className="card more-card">
          <strong>Yangi analitika xodimi</strong>
          <Field label="Xodim kodi" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} />
          <p className="row-sub">Kodni xodim botda /myid buyrug‘i orqali oladi.</p>
          <Field label="Ism" value={name} onChange={(event) => setName(event.target.value)} />
          <Switch label="Mijoz ismini ko‘rsatish" checked={showNew} onChange={setShowNew} />
          {saveError ? <p className="field-error" role="alert">{saveError}</p> : null}
          <div className="more-actions">
            <Button loading={busy !== null} onClick={() => void add()}>Saqlash</Button>
            <Button variant="plain" onClick={() => { setAdding(false); setSaveError(null); }}>Bekor qilish</Button>
          </div>
        </div>
      ) : <Button onClick={() => setAdding(true)}>+ Yangi xodim</Button>}
      {!adding && saveError ? <p className="field-error" role="alert">{saveError}</p> : null}
      {people.length === 0 ? <EmptyState title="Hozircha analitika xodimi yo‘q." /> : (
        <ul className="list">
          {people.map((person) => (
            <li key={person.uid}>
              <div className="card more-card">
                <div className="more-card-head">
                  <strong>{person.name}</strong>
                  <span className="row-sub">Analitika xodimi</span>
                </div>
                <Switch label="Ruxsat ochiq" checked={person.enabled} disabled={busy !== null} onChange={(value) => void save({ ...person, enabled: value })} />
                <Switch label="Mijoz ismini ko‘rsatish" checked={person.showCustomer} disabled={busy !== null} onChange={(value) => void save({ ...person, showCustomer: value })} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

type Manager = { uid: string; name: string; enabled: boolean };

function ShopManagers() {
  const [managers, setManagers] = useState<Manager[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const raw = await api<unknown>("view", { view: "shop" });
      setManagers(recs(isRec(raw) ? raw.managers : []).map((item) => ({ uid: str(item.uid), name: str(item.name) || "Nomsiz", enabled: on(item.enabled) })));
    } catch (loadError: unknown) {
      setError(messageOf(loadError));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (uid: string, managerName: string, enabled: boolean) => {
    setBusy(uid);
    setSaveError(null);
    try {
      await runAction("shop_manager", [uid, managerName, enabled ? "1" : "0"]);
      await load();
      return true;
    } catch (err: unknown) {
      setSaveError(messageOf(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const add = async () => {
    if (!code.trim() || !name.trim()) { setSaveError("Kod va ismni kiriting."); return; }
    if (await save(code.trim(), name.trim(), true)) { setAdding(false); setCode(""); setName(""); }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  return (
    <>
      <p className="note">Do‘kon menejerlari faqat do‘kon sotuvlarini boshqaradi.</p>
      {adding ? (
        <div className="card more-card">
          <strong>Yangi menejer</strong>
          <Field label="Menejer kodi" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} />
          <p className="row-sub">Kodni menejer botda /myid buyrug‘i orqali oladi.</p>
          <Field label="Ism" value={name} onChange={(event) => setName(event.target.value)} />
          {saveError ? <p className="field-error" role="alert">{saveError}</p> : null}
          <div className="more-actions">
            <Button loading={busy !== null} onClick={() => void add()}>Ruxsatni ochish</Button>
            <Button variant="plain" onClick={() => { setAdding(false); setSaveError(null); }}>Bekor qilish</Button>
          </div>
        </div>
      ) : <Button onClick={() => setAdding(true)}>+ Menejer</Button>}
      {!adding && saveError ? <p className="field-error" role="alert">{saveError}</p> : null}
      {managers.length === 0 ? <EmptyState title="Hozircha do‘kon menejeri yo‘q." /> : (
        <ul className="list">
          {managers.map((manager) => (
            <li key={manager.uid}>
              <div className="card more-card">
                <div className="more-card-head">
                  <strong>{manager.name}</strong>
                  <span className={manager.enabled ? "more-badge is-on" : "more-badge"}>{manager.enabled ? "Faol" : "Yopilgan"}</span>
                </div>
                <Switch label="Do‘kon menejeri ruxsati" checked={manager.enabled} disabled={busy !== null} onChange={(value) => void save(manager.uid, manager.name, value)} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ExcelPage() {
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void api<unknown>("view", { view: "excel" })
      .then((value) => { if (!cancelled) setData(typeof value === "object" && value ? value as Record<string, unknown> : null); })
      .catch((loadError: unknown) => { if (!cancelled) setError(messageOf(loadError)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const open = () => {
    setRequestId(newRequestId());
    setActionError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setActionError(null);
    try {
      await runAction("set_excel_url", [values.url], requestId);
      setAction(false);
      window.location.reload();
    } catch (saveError: unknown) {
      setActionError(messageOf(saveError));
    } finally {
      setBusy(false);
    }
  };
  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  const url = typeof data?.url === "string" ? data.url : "";
  return (
    <section className="section">
      <PageHead title="Excel" back="/koproq" />
      {url ? <a className="card more-link" href={url} target="_blank" rel="noreferrer">Excel havolasini ochish</a> : <EmptyState />}
      <Button variant="tinted" onClick={open}>Havolani sozlash</Button>
      <ActionSheet open={action} title="Excel havolasi" fields={[{ name: "url", label: "Havola", value: url }]} busy={busy} error={actionError} onClose={() => setAction(false)} onSubmit={(values) => void submit(values)} />
    </section>
  );
}

function ProfilePage() {
  const session = useSession();
  const [reload, setReload] = useState(false);
  const role = ROLE_LABEL[session.role as Role] ?? "Ruxsat yo‘q";
  return (
    <section className="section">
      <PageHead title="Profil" back="/koproq" />
      <div className="card more-profile">
        <strong>{session.name ?? role}</strong>
        <span className="row-sub">{role}</span>
      </div>
      <Button variant="tinted" onClick={() => setReload(true)}>Ma’lumotlarni yangilash</Button>
      {reload ? <ProfileReload /> : null}
    </section>
  );
}

function ProfileReload() {
  useEffect(() => window.location.reload(), []);
  return <LoadingState />;
}
