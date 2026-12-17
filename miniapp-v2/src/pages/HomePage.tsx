import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";

import { featuresFor, visibleTabs } from "../catalog";
import { FeatureIcon } from "../components/Icons";
import { EmptyState } from "../components/States";
import { SummaryCards } from "../components/SummaryCards";
import { useSession } from "../session";
import { api } from "../api";
import { won } from "../format";
import "../home.css";

const ACTIONS = [
  ["expense", "+ Xarajat", "/moliya/expenses"],
  ["pick", "✓ Yuk olindi", "/tovarlar/pending"],
  ["sale", "+ Sotuv", "/savdo/customers"],
  ["customer-pay", "+ Mijoz to‘lovi", "/savdo/customers"],
  ["card-pay", "Karta to‘lovi", "/moliya/banks"],
  ["new-purchase", "+ Yangi xarid", "/bosh/new-purchase"],
] as const;

export function HomePage() {
  const session = useSession();
  const navigate = useNavigate();
  const [attention, setAttention] = useState<{ title: string; to: string }[]>([]);
  const [company, setCompany] = useState(() => readHomeCompany());
  const [companies, setCompanies] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [customers, banks, pickup] = await Promise.all([
        session.rights.includes("sales_read") || session.role === "admin" || session.role === "business"
          ? api<unknown>("view", { view: "customers" }).catch(() => null)
          : Promise.resolve(null),
        session.rights.includes("banks") || session.role === "admin" || session.role === "business"
          ? api<unknown>("view", { view: "banks" }).catch(() => null)
          : Promise.resolve(null),
        session.rights.includes("pickup") || session.rights.includes("pick") || session.role === "admin" || session.role === "business"
          ? api<unknown>("view", { view: "pickup" }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      const notices: { title: string; to: string }[] = [];
      if (Array.isArray(customers)) {
        const top = (customers as Record<string, unknown>[]).filter((customer) => typeof customer.balance === "number" && (customer.balance as number) > 0).sort((a, b) => (b.balance as number) - (a.balance as number))[0];
        if (top) notices.push({ title: `${typeof top.name === "string" ? top.name : "Mijoz"} · ${won(top.balance as number)} qarz`, to: "/savdo/customers" });
      }
      if (Array.isArray(banks)) {
        for (const bank of banks as Record<string, unknown>[]) {
          const limit = typeof bank.limit_krw === "number" ? bank.limit_krw : 0;
          const available = typeof bank.available === "number" ? bank.available : 0;
          if (bank.kind === "credit" && limit > 0 && available / limit < 0.2) {
            notices.push({ title: `${typeof bank.bank === "string" ? bank.bank : "Bank"} · limiti kam qoldi`, to: "/moliya/banks" });
            break;
          }
        }
      }
      if (Array.isArray(pickup) && pickup.length > 0) {
        notices.push({ title: `${pickup.length} ta yuk olinmagan`, to: "/tovarlar/pending" });
      }
      setAttention(notices);
      const names = new Set<string>();
      if (Array.isArray(pickup)) {
        for (const item of pickup as Record<string, unknown>[]) {
          const name = typeof item.company_name === "string" ? item.company_name : typeof item.company === "string" ? item.company : "";
          if (name) names.add(name);
        }
      }
      setCompanies([...names]);
    })();
    return () => {
      cancelled = true;
    };
  }, [session]);
  const items = featuresFor("home", session);
  if (items.length === 0) {
    const next = visibleTabs(session)[0];
    return next ? <Navigate to={next.path} replace /> : <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  }
  const allowed = new Set(items.map((item) => item.id));
  const actions = ACTIONS.filter(([id]) => allowed.has(id));
  const search = items.find((item) => item.id === "search");

  return (
    <>
      {search ? (
        <input
          className="input search-bar"
          readOnly
          aria-label="Qidiruv"
          placeholder="Qidiruv: buyurtma, model, mijoz, karta…"
          onClick={() => navigate("/qidiruv")}
          onKeyDown={(event) => {
            if (event.key === "Enter") navigate("/qidiruv");
          }}
        />
      ) : null}
      {attention.length > 0 ? (
        <section className="section">
          <h2 className="section-title">Diqqat talab qiladi</h2>
          <ul className="list">
            {attention.map((item) => (
              <li key={item.to + item.title}>
                <button type="button" className="row-card" onClick={() => navigate(item.to)}>
                  <span className="row-body"><span className="row-title">{item.title}</span></span>
                  <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {allowed.has("company-filter") ? (
        <div className="chips goods-companies" aria-label="Kompaniya">
          {["Barchasi", ...companies].map((name) => (
            <button
              type="button"
              key={name}
              className={name === company ? "chip chip-toggle is-active" : "chip chip-toggle"}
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
      <SummaryCards />
      {actions.length > 0 ? (
        <section className="section">
          <h2 className="section-title">Tezkor amallar</h2>
          <div className="action-grid">
            {actions.map(([id, label, to]) => (
                <button type="button" className="action-btn" key={id} onClick={() => id === "new-purchase" ? window.open("https://t.me/", "_blank", "noopener,noreferrer") : navigate(to)}>
                <FeatureIcon id={id} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

function readHomeCompany(): string {
  try {
    return window.localStorage.getItem("doda-goods-company") ?? "Barchasi";
  } catch {
    return "Barchasi";
  }
}

function writeHomeCompany(value: string): void {
  try {
    window.localStorage.setItem("doda-goods-company", value);
  } catch {
    // Storage unavailable — the filter still works for this session.
  }
}
