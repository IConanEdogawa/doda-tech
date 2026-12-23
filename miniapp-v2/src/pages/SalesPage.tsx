import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { MonthPill, PageHead } from "../components/PageHead";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { SearchBar } from "../components/SearchBar";
import { idText, isRec, num, recs, showToast, str, type Rec } from "../components/SheetForm";
import { Button } from "../components/ui";
import { messageOf, usd } from "../format";
import { matchesQuery } from "../goods/api-types";
import { ExportView } from "../sales/ExportView";
import { SaleSheet } from "../sales/SaleSheet";
import { ShopView } from "../sales/ShopView";
import { useSession } from "../session";
import "../sales.css";

type SalesTab = "customers" | "export" | "returns" | "shop";

const SALES_TITLE: Record<SalesTab, string> = {
  customers: "Sotuvlar",
  export: "Eksport hisobi",
  returns: "Qaytarish",
  shop: "Do‘kon",
};

export function SalesPage() {
  const session = useSession();
  const navigate = useNavigate();
  const { featureId } = useParams();
  const tabs = useMemo(() => {
    const owner = session.role === "admin" || session.role === "business";
    const items: { id: SalesTab; label: string }[] = [];
    if (owner || session.rights.includes("sales_read") || session.rights.includes("sales_manage")) items.push({ id: "customers", label: "Mijozlar" });
    if (owner || session.rights.includes("sales_read")) items.push({ id: "export", label: "Eksport" }, { id: "returns", label: "Qaytarish" });
    if (owner || session.role === "manager" || session.rights.includes("shop_read") || session.rights.includes("shop_manage")) items.push({ id: "shop", label: "Do‘kon" });
    return items;
  }, [session]);
  const fromUrl = featureId && tabs.some((tab) => tab.id === featureId) ? (featureId as SalesTab) : null;
  const [chosen, setActive] = useState<SalesTab>(() => fromUrl ?? tabs[0]?.id ?? "customers");
  // The URL decides the sub-tab, so menu links (/savdo/export, /savdo/shop…) open the right one.
  const active: SalesTab = fromUrl ?? (tabs.some((tab) => tab.id === chosen) ? chosen : tabs[0]?.id ?? "customers");
  const [data, setData] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    // Mijozlar and Eksport both come from export_sales ({customers, batches, stock, legacy}), as in miniapp/app.js.
    const view = active === "customers" || active === "export" ? "export_sales"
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
  const owner = session.role === "admin" || session.role === "business";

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
      {error ? <ErrorState message={error} onRetry={() => setReload((value) => value + 1)} /> : data === null ? <LoadingState /> : (
        active === "customers" ? <CustomersView data={data} navigate={navigate} canManage={owner || session.rights.includes("sales_manage")} /> :
        active === "export" ? <ExportView data={data} canManage={owner || session.rights.includes("sales_manage")} /> :
        active === "returns" ? <ReturnsView data={data} /> :
        <ShopView data={data} role={session.role} rights={session.rights} />
      )}
    </section>
  );
}

function CustomersView({ data, navigate, canManage }: { data: unknown; navigate: (to: string) => void; canManage: boolean }) {
  const record = isRec(data) ? data : {};
  const customers = Array.isArray(data) ? recs(data) : recs(record.customers);
  const stock = recs(record.stock);
  const [query, setQuery] = useState("");
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const wantsPay = params.get("open") === "pay";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState<{ id: string; key: string }>({ id: "", key: "" });
  const totalDebt = customers.reduce((sum, customer) => sum + Math.max(0, num(customer.balance)), 0);
  const manage = canManage && record.can_manage !== false;
  useEffect(() => {
    if (params.get("open") === "sale" && manage && stock.length) {
      openForm();
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, stock.length, manage]);
  const openForm = () => {
    setIds({ id: newRequestId(), key: "" });
    setError(null);
    setOpen(true);
  };
  const submit = async (args: unknown[]) => {
    const key = JSON.stringify(args);
    const requestId = ids.key && ids.key !== key ? newRequestId() : ids.id;
    setIds({ id: requestId, key });
    setBusy(true);
    setError(null);
    try {
      // [name, date, JSON lines, rate] — see customer_v2.create
      await runAction("customer_v2_create", args, requestId);
      setOpen(false);
      showToast("✓ Sotuv saqlandi");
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
      {wantsPay ? <p className="note">To‘lov kiritish uchun mijozni tanlang.</p> : null}
      {manage ? (
        stock.length ? <Button onClick={openForm}>+ Yangi mijoz / sotuv</Button> : <p className="row-sub">Yangi sotuv uchun omborda mahsulot bo‘lishi kerak.</p>
      ) : null}
      {customers.length === 0 ? <EmptyState title="Mijoz birinchi sotuvda yaratiladi." /> : null}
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
                  onClick={() => navigate("/savdo/mijoz/" + encodeURIComponent(name) + (id ? "?id=" + encodeURIComponent(id) : ""))}
                >
                  <span className="row-body">
                    <span className="row-title">{name}</span>
                    <span className="row-sub">{balance > 0 ? "Qarz " + usd(balance) : balance < 0 ? "Oldindan to‘lov " + usd(-balance) : "Hisob-kitob yopiq"}</span>
                    {customer.spent != null ? <span className="row-sub">Jami berilgan: {usd(num(customer.spent))} · To‘langan: {usd(num(customer.paid))}</span> : null}
                  </span>
                  <svg className="row-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                </button>
              </li>
            );
          })}
      </ul>
      {open ? (
  <SaleSheet
    open={open}
    stock={stock}
    customers={customers}
    busy={busy}
    error={error}
    onClose={() => setOpen(false)}
    onSubmit={(args) => void submit(args)}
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
      {returns.length === 0 ? <EmptyState /> : (
        <ul className="list sales-list">
          {returns.map((item, index) => (
            <li key={idText(item.id) || String(index)} className="card sales-card">
              <strong>{str(item.model) || "Sotuv"}</strong>
              <span className="row-sub">{str(item.customer) ? str(item.customer) + " · " : ""}#{idText(item.batch)} · {num(item.qty)} dona · {usd(num(item.price))}</span>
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

