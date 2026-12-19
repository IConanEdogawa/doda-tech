import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { SearchBar } from "../components/SearchBar";
import { Button } from "../components/ui";
import { formatDate, messageOf, usd } from "../format";
import { matchesQuery } from "../goods/api-types";
import { useSession } from "../session";
import "../sales.css";

type SalesTab = "customers" | "export" | "returns" | "shop";

export function SalesPage() {
  const session = useSession();
  const navigate = useNavigate();
  const { featureId } = useParams();
  const tabs = useMemo(() => {
    const owner = session.role === "admin" || session.role === "business";
    const items: { id: SalesTab; label: string }[] = [];
    if (owner || session.rights.includes("sales_read") || session.rights.includes("sales_manage")) items.push({ id: "customers", label: "Mijozlar" });
    if (owner || session.rights.includes("sales_read")) items.push({ id: "export", label: "Eksport" }, { id: "returns", label: "Qaytarish" });
    if (owner || session.rights.includes("shop_read") || session.rights.includes("shop_manage")) items.push({ id: "shop", label: "Do‘kon" });
    return items;
  }, [session]);
  const [active, setActive] = useState<SalesTab>(() => {
    if (featureId && tabs.some((tab) => tab.id === featureId)) return featureId as SalesTab;
    return tabs[0]?.id ?? "customers";
  });
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    const view = active === "customers" ? "customers"
      : active === "export" ? "export_sales"
      : active === "returns" ? "sale_returns"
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

  return (
    <section className="section">
      <h2 className="section-title">Savdo</h2>
      <SegmentedTabs tabs={tabs} active={active} onSelect={(id) => setActive(id as SalesTab)} />
      {error ? <ErrorState message={error} onRetry={() => setReload((value) => value + 1)} /> : data === null ? <LoadingState /> : (
        active === "customers" ? <CustomersView data={data} navigate={navigate} sessionRight={session} /> :
        active === "export" ? <ExportView data={data} /> :
        active === "returns" ? <ReturnsView data={data} /> :
        <ShopView data={data} />
      )}
    </section>
  );
}

function CustomersView({ data, navigate, sessionRight }: { data: unknown; navigate: (to: string) => void; sessionRight: ReturnType<typeof useSession> }) {
  const customers = Array.isArray(data) ? data as Record<string, unknown>[] : [];
  const [query, setQuery] = useState("");
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const totalDebt = customers.reduce((sum, customer) => sum + positiveNumber(customer.balance), 0);
  const canManage = sessionRight.role === "admin" || sessionRight.role === "business" || sessionRight.rights.includes("sales_manage");
  const open = () => {
    setRequestId(newRequestId());
    setError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setError(null);
    try {
      await runAction("customer_v2_create", [values.name, values.date, values.payload, values.rate], requestId);
      setAction(false);
      showSalesToast("✓ Saqlandi");
      window.location.reload();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="card sales-summary"><span>Mijozlarning umumiy qarzi</span><strong>{usd(totalDebt)}</strong></div>
      <SearchBar value={query} onChange={setQuery} placeholder="Mijoz ismini izlang…" />
      {canManage ? <Button onClick={open}>+ Yangi mijoz / sotuv</Button> : null}
      <ul className="list sales-list">
        {customers
          .filter((customer) => matchesQuery(typeof customer.name === "string" ? customer.name : "", query))
          .map((customer, index) => {
            const name = typeof customer.name === "string" ? customer.name : "Mijoz";
            const balance = numberValue(customer.balance);
            return (
              <li key={String(customer.id ?? name ?? index)}>
                <button type="button" className="row-card" onClick={() => navigate(`/savdo/mijoz/${encodeURIComponent(name)}`)}>
                  <span className="row-body">
                    <span className="row-title">{name}</span>
                    <span className="row-sub">{balance > 0 ? `Qarz ${usd(balance)}` : balance < 0 ? `Oldindan to‘lov ${usd(-balance)}` : "Hisob-kitob yopiq"}</span>
                  </span>
                  <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </li>
            );
          })}
      </ul>
      <ActionSheet
        open={action}
        title="Yangi mijoz / sotuv"
        fields={[
          { name: "name", label: "Mijoz" },
          { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
          { name: "payload", label: "Yuk ma’lumoti" },
          { name: "rate", label: "Kurs", type: "number" },
        ]}
        busy={busy}
        error={error}
        onClose={() => setAction(false)}
        onSubmit={(values) => void submit(values)}
      />
    </>
  );
}

function ExportView({ data }: { data: unknown }) {
  const sales = Array.isArray(data) ? data as Record<string, unknown>[] : [];
  return sales.length === 0 ? <EmptyState /> : (
    <ul className="list sales-list">
      {sales.map((sale, index) => (
        <li key={String(sale.id ?? index)} className="card sales-card">
          <strong>{typeof sale.model === "string" ? sale.model : "Eksport partiyasi"}</strong>
          <span className="row-sub">{formatDate(sale.dt)} · {usd(numberValue(sale.total))}</span>
        </li>
      ))}
    </ul>
  );
}

function ReturnsView({ data }: { data: unknown }) {
  const returns = Array.isArray(data) ? data as Record<string, unknown>[] : [];
  const [action, setAction] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const open = (item: Record<string, unknown>) => {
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
      showSalesToast("✓ Saqlandi");
      window.location.reload();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {returns.length === 0 ? <EmptyState /> : (
        <ul className="list sales-list">
          {returns.map((item, index) => (
            <li key={String(item.id ?? index)} className="card sales-card">
              <strong>{typeof item.model === "string" ? item.model : "Sotuv"}</strong>
              <span className="row-sub">{typeof item.customer === "string" ? item.customer + " · " : ""}#{String(item.batch ?? "")} · {numberValue(item.qty)} dona · {usd(numberValue(item.price))}</span>
              {item.safe === true && numberValue(item.max_return) > 0 ? (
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
          { name: "qty", label: `Soni (maks. ${numberValue(action?.max_return)})`, type: "number", value: numberValue(action?.max_return) || 1 },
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

function ShopView({ data }: { data: unknown }) {
  const shop = data && typeof data === "object" ? data as Record<string, unknown> : {};
  const balance = numberValue(shop.balance);
  return (
    <div className="card sales-card">
      <strong>Do‘kon</strong>
      <span className="row-sub">Qoldiq: {balance} dona</span>
    </div>
  );
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function positiveNumber(value: unknown): number {
  const number = numberValue(value);
  return number > 0 ? number : 0;
}
function showSalesToast(text: string): void {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2400);
}
