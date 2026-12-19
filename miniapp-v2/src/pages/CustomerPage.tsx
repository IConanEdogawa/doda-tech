import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { PageHead } from "../components/PageHead";
import { idText, isRec, num, recs, str, type Rec } from "../components/SheetForm";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { formatDate, messageOf, usd, won } from "../format";
import "../sales.css";

export function CustomerPage() {
  const { name = "" } = useParams();
  const [params] = useSearchParams();
  const customerName = decodeURIComponent(name);
  const [customer, setCustomer] = useState<Rec | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const [statement, setStatement] = useState<Rec | null>(null);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    // export_sales has customers[] with {id, name, balance, goods, payments}; view=customers has no id.
    void api<unknown>("view", { view: "export_sales" }).then(async (exportSales) => {
      if (cancelled) return;
      const record = isRec(exportSales) ? exportSales : {};
      const wanted = customerName.trim().toLocaleLowerCase();
      const queryId = params.get("id");
      const list = recs(record.customers);
      const found = (queryId ? list.find((item) => idText(item.id) === queryId) : undefined)
        ?? list.find((item) => str(item.name).trim().toLocaleLowerCase() === wanted)
        ?? null;
      const id = found ? idText(found.id) : queryId && /^\d+$/.test(queryId) ? queryId : findCustomerId(record, customerName);
      setCustomer(found ?? (id ? { name: customerName } : null));
      setCustomerId(id);
      if (id) {
        try {
          // customer_check expects the customer id in "customer", not the name.
          const check = await api<unknown>("customer_check", { customer: Number(id) });
          if (!cancelled) {
            setStatement(isRec(check) ? check : null);
            setStatementError(null);
          }
        } catch (checkError: unknown) {
          if (!cancelled) setStatementError(messageOf(checkError));
        }
      } else if (!cancelled) {
        setStatementError("Mijoz aniqlanmadi.");
      }
      if (!cancelled) setLoading(false);
    }).catch((loadError: unknown) => {
      if (!cancelled) {
        setError(messageOf(loadError));
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [customerName, params, reload]);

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
    } catch (payError: unknown) {
      setActionError(messageOf(payError));
    } finally {
      setBusy(false);
    }
  };

  const head = <PageHead title={customer ? str(customer.name) || customerName : customerName || "Mijoz"} back="/savdo/customers" />;

  if (loading) return <section className="section">{head}<LoadingState /></section>;
  if (error) return <section className="section">{head}<ErrorState message={error} onRetry={() => setReload((value) => value + 1)} /></section>;
  if (!customer) return <section className="section">{head}<EmptyState title="Mijoz topilmadi." /></section>;
  const balance = customer.balance != null ? num(customer.balance) : statement ? num(statement.closing) : 0;
  const goods = recs(customer.goods);
  const payments = recs(customer.payments);
  return (
    <section className="section">
      {head}
      <div className="card sales-card">
        <strong>{balance > 0 ? "Qarz " + usd(balance) : balance < 0 ? "Oldindan to‘lov " + usd(-balance) : "Hisob-kitob yopiq"}</strong>
        {customer.spent != null ? <span className="row-sub">Jami berilgan: {usd(num(customer.spent))} · To‘langan: {usd(num(customer.paid))}</span> : null}
        <div className="goods-actions"><Button onClick={open}>+ To‘lov kiritish</Button></div>
      </div>

      <div className="card sales-card">
        <strong>Hisob-kitob</strong>
        {statementError ? <span className="row-sub">{statementError}</span> : statement ? <Statement data={statement} /> : <span className="row-sub">Ma’lumot yo‘q.</span>}
      </div>

      {goods.length || payments.length ? (
        <details className="card sales-card">
          <summary>Barcha harakatlar</summary>
          {goods.map((item, index) => (
            <div key={"g" + index} className="sales-line">
              <span>{str(item.model)} · {num(item.qty)} dona · {usd(num(item.total))}</span>
              <span className="row-sub">{formatDate(item.dt)} · {usd(num(item.price))} / dona{str(item.specs) ? " · " + str(item.specs) : ""}</span>
            </div>
          ))}
          {payments.map((item, index) => (
            <div key={"p" + index} className="sales-line">
              <span>{formatDate(item.dt)} · −{usd(num(item.amount))}</span>
              {item.won != null ? <span className="row-sub">{won(num(item.won))}{item.rate ? " · Kurs: " + str(item.rate) : ""}</span> : null}
            </div>
          ))}
        </details>
      ) : null}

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

/** customer_check statement: opening, goods[], payments[], closing (USD cents). */
function Statement({ data }: { data: Rec }) {
  const goods = recs(data.goods);
  const payments = recs(data.payments);
  const opening = num(data.opening);
  const closing = num(data.closing);
  return (
    <>
      <span className="row-sub">{formatDate(data.start)} dan {formatDate(data.dt)} gacha</span>
      <div className="sales-line">
        <span>Davr boshidagi qoldiq</span>
        <strong>{opening < 0 ? "Oldindan to‘lov " + usd(-opening) : usd(opening)}</strong>
      </div>
      <div className="sales-block">
        <strong>Berilgan mahsulotlar ({goods.length})</strong>
        {goods.length === 0 ? <span className="row-sub">Bu davrda mahsulot berilmagan.</span> : null}
        {goods.map((item, index) => (
          <div key={index} className="sales-line">
            <span>{str(item.model)} · {num(item.qty)} dona · {usd(num(item.total))}</span>
            <span className="row-sub">{formatDate(item.dt)} · {usd(num(item.price))} / dona{str(item.specs) ? " · " + str(item.specs) : ""}</span>
          </div>
        ))}
      </div>
      <div className="sales-block">
        <strong>To‘lovlar ({payments.length})</strong>
        {payments.length === 0 ? <span className="row-sub">Bu davrda to‘lov yo‘q.</span> : null}
        {payments.map((item, index) => (
          <div key={index} className="sales-line">
            <span>{formatDate(item.dt)} · −{usd(num(item.amount))}</span>
          </div>
        ))}
      </div>
      <div className="sales-line">
        <span>Yakuniy qoldiq</span>
        <strong>{closing > 0 ? "Qarz " + usd(closing) : closing < 0 ? "Oldindan to‘lov " + usd(-closing) : "Hisob-kitob yopiq"}</strong>
      </div>
    </>
  );
}

/** Finds the customer id by name in export_sales: customers[] has {id, name}; batches[] has {customer, name}. */
function findCustomerId(record: Rec, name: string): string | null {
  const wanted = name.trim().toLocaleLowerCase();
  const same = (value: unknown) => typeof value === "string" && value.trim().toLocaleLowerCase() === wanted;
  for (const item of recs(record.customers)) {
    if (same(item.name) && idText(item.id)) return idText(item.id);
  }
  for (const item of recs(record.batches)) {
    if (same(item.name) && idText(item.customer)) return idText(item.customer);
  }
  return null;
}
