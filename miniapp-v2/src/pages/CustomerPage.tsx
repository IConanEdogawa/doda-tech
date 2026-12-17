import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { messageOf } from "../format";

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

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      api<unknown>("view", { view: "customers" }).catch(() => []),
      api<unknown>("customer_check", { name: customerName }).catch(() => null),
    ]).then(([customers, check]) => {
      if (cancelled) return;
      const found = Array.isArray(customers)
        ? (customers as Record<string, unknown>[]).find((item) => item.name === customerName) ?? null
        : null;
      setCustomer(found);
      setStatement(check);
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
    setBusy(true);
    setActionError(null);
    try {
      await api("action", {
        cmd: "customer_v2_pay",
        args: [customer?.id, Number(values.amount), values.date, Number(values.rate), values.currency, Number(values.real)],
        requestId,
      });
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
        <strong>{balance > 0 ? `Qarz $${balance.toLocaleString("en-US")}` : balance < 0 ? `Oldindan to‘lov $${Math.abs(balance).toLocaleString("en-US")}` : "Hisob-kitob yopiq"}</strong>
        <div className="goods-actions"><Button onClick={open}>+ To‘lov kiritish</Button></div>
      </div>
      {statement ? <div className="card sales-card"><strong>Hisob-kitob</strong><pre className="sales-statement">{JSON.stringify(statement, null, 2)}</pre></div> : null}
      <ActionSheet
        open={action}
        title="Mijoz to‘lovi"
        fields={[
          { name: "amount", label: "Summa USD", type: "number" },
          { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
          { name: "rate", label: "Kurs", type: "number" },
          { name: "currency", label: "Valyuta", value: "USD" },
          { name: "real", label: "Haqiqiy summa", type: "number" },
        ]}
        busy={busy}
        error={actionError}
        onClose={() => setAction(false)}
        onSubmit={(values) => void submit(values)}
      />
    </section>
  );
}
