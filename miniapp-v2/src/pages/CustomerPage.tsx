import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { messageOf, usd } from "../format";

export function CustomerPage() {
  const { name = "" } = useParams();
  const customerName = decodeURIComponent(name);
  const [customer, setCustomer] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const [statement, setStatement] = useState<unknown>(null);
  // view=customers has no id; the id comes from export_sales.
  const [customerId, setCustomerId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      api<unknown>("view", { view: "customers" }).catch(() => []),
      api<unknown>("customer_check", { name: customerName }).catch(() => null),
      api<unknown>("view", { view: "export_sales" }).catch(() => null),
    ]).then(([customers, check, exportSales]) => {
      if (cancelled) return;
      const found = Array.isArray(customers)
        ? (customers as Record<string, unknown>[]).find((item) => item.name === customerName) ?? null
        : null;
      setCustomer(found);
      setStatement(check);
      setCustomerId(findCustomerId(exportSales, customerName));
      setLoading(false);
    }).catch((loadError: unknown) => {
      if (!cancelled) {
        setError(messageOf(loadError));
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [customerName]);

  const open = () => {
    setRequestId(newRequestId());
    setActionError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    if (customerId == null) {
      setActionError("Mijoz aniqlanmadi. Sahifani yangilab ko‘ring.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      // [id, summa USD, sana, kurs, wonga almashtirish sanasi, haqiqiy KRW]
      await runAction(
        "customer_v2_pay",
        [customerId, values.amount, values.date, values.rate, values.exchangeDate || values.date, values.real || "0"],
        requestId,
      );
      setAction(false);
      window.location.reload();
    } catch (actionError: unknown) {
      setActionError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!customer) return <EmptyState title="Mijoz topilmadi." />;
  const balance = typeof customer.balance === "number" ? customer.balance : 0;
  return (
    <section className="section">
      <h2 className="section-title">{customerName}</h2>
      <div className="card sales-card">
        <strong>{balance > 0 ? `Qarz ${usd(balance)}` : balance < 0 ? `Oldindan to‘lov ${usd(-balance)}` : "Hisob-kitob yopiq"}</strong>
        <div className="goods-actions"><Button onClick={open}>+ To‘lov kiritish</Button></div>
      </div>
      {statement ? <div className="card sales-card"><strong>Hisob-kitob</strong><pre className="sales-statement">{JSON.stringify(statement, null, 2)}</pre></div> : null}
      <ActionSheet
        open={action}
        title="Mijoz to‘lovi"
        fields={[
          { name: "amount", label: "Summa USD", type: "number" },
          { name: "date", label: "Pul olingan sana", placeholder: "YYYY-MM-DD" },
          { name: "rate", label: "Dollar kursi (KRW / USD)", type: "number" },
          { name: "exchangeDate", label: "Wonga almashtirish sanasi", placeholder: "YYYY-MM-DD" },
          { name: "real", label: "Haqiqiy KRW (avtomatik hisob uchun 0)", type: "number", value: 0 },
        ]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(false)}
        onSubmit={(values) => void submit(values)}
      />
    </section>
  );
}

/** Finds the customer id by name in export_sales: customers[] has {id, name}; batches[] has {customer, name}. */
function findCustomerId(data: unknown, name: string): number | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const wanted = name.trim().toLocaleLowerCase();
  const same = (value: unknown) => typeof value === "string" && value.trim().toLocaleLowerCase() === wanted;
  const idOf = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null);
  if (Array.isArray(record.customers)) {
    for (const item of record.customers as Record<string, unknown>[]) {
      if (item && same(item.name) && idOf(item.id) != null) return idOf(item.id);
    }
  }
  if (Array.isArray(record.batches)) {
    for (const item of record.batches as Record<string, unknown>[]) {
      if (item && same(item.name) && idOf(item.customer) != null) return idOf(item.customer);
    }
  }
  return null;
}
