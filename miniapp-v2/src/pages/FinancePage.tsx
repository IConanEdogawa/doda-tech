import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";

import { api, newRequestId } from "../api";
import { ActionSheet } from "../components/ActionSheet";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Button } from "../components/ui";
import { formatDate, messageOf, won } from "../format";
import { companyName } from "../goods/api-types";
import { useSession } from "../session";
import "../finance.css";

type FinanceTab = "banks" | "expenses" | "companies" | "profit";
type ViewData = Record<string, unknown>;

export function FinancePage() {
  const session = useSession();
  const { featureId } = useParams();
  const tabs = useMemo(() => {
    const items: { id: FinanceTab; label: string }[] = [];
    const owner = session.role === "admin" || session.role === "business";
    if (owner || session.rights.some((right) => right.startsWith("bank"))) items.push({ id: "banks", label: "Banklar" });
    if (owner || session.rights.some((right) => right.startsWith("expense"))) items.push({ id: "expenses", label: "Xarajatlar" });
    if (owner || session.role === "operations") items.push({ id: "companies", label: "Kompaniyalar" });
    if (owner || session.rights.includes("profit_read")) items.push({ id: "profit", label: "Foyda" });
    return items;
  }, [session]);
  const [active, setActive] = useState<FinanceTab>(() => {
    if (featureId && tabs.some((tab) => tab.id === featureId)) return featureId as FinanceTab;
    const stored = readStored("doda-finance-tab");
    return tabs.some((tab) => tab.id === stored) ? (stored as FinanceTab) : tabs[0]?.id ?? "banks";
  });
  const [data, setData] = useState<ViewData>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const views: Record<FinanceTab, string[]> = {
      banks: ["banks", "customers"],
      expenses: ["expenses", "expense_center"],
      companies: ["company_center", "expense_balance"],
      profit: ["profit"],
    };
    void Promise.all(views[active].map((view) => api<unknown>("view", { view }).catch(() => null)))
      .then((results) => {
        if (cancelled) return;
        setData(Object.fromEntries(views[active].map((view, index) => [view, results[index]])));
      })
      .catch((loadError: unknown) => setError(messageOf(loadError)))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, reload]);

  if (tabs.length === 0) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;

  const select = (tab: FinanceTab) => {
    setActive(tab);
    writeStored("doda-finance-tab", tab);
  };

  return (
    <section className="section">
      <h2 className="section-title">Moliya</h2>
      <SegmentedTabs
        tabs={tabs}
        active={active}
        onSelect={(id) => select(id as FinanceTab)}
      />
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => setReload((value) => value + 1)} /> : (
        <>
          {active === "banks" ? <BanksView data={data} sessionRight={session} /> : null}
          {active === "expenses" ? <ExpensesView data={data} sessionRight={session} /> : null}
          {active === "companies" ? <CompaniesView data={data} sessionRight={session} /> : null}
          {active === "profit" ? <ProfitView data={data} /> : null}
        </>
      )}
    </section>
  );
}

function BanksView({ data, sessionRight }: { data: ViewData; sessionRight: ReturnType<typeof useSession> }) {
  const banks = Array.isArray(data.banks) ? data.banks as Record<string, unknown>[] : [];
  const customers = Array.isArray(data.customers) ? data.customers as Record<string, unknown>[] : [];
  const [action, setAction] = useState<{ cmd: string; bank: Record<string, unknown> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const canPay = sessionRight.role === "admin" || sessionRight.role === "business" || sessionRight.rights.includes("bank_pay");
  const canEdit = sessionRight.role === "admin" || sessionRight.role === "business" || sessionRight.rights.includes("bank_edit");
  const open = (cmd: string, bank: Record<string, unknown>) => {
    setRequestId(newRequestId());
    setError(null);
    setAction({ cmd, bank });
  };
  const submit = async (values: Record<string, string>) => {
    if (!action) return;
    setBusy(true);
    setError(null);
    try {
      const bankId = action.bank.id;
      const args = action.cmd === "pay" || action.cmd === "deposit"
        ? [bankId, Number(values.amount), values.date]
        : [bankId, values.name, Number(values.limit), Number(values.opening)];
      await api("action", { cmd: action.cmd, args, requestId });
      setAction(null);
      showFinanceToast("✓ Saqlandi");
      window.location.reload();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="finance-summary">
        <div className="card finance-summary-card">
          <span>Mijozlar qarzi</span>
          <strong>{won(customers.reduce((sum, item) => sum + positiveNumber(item.balance), 0))}</strong>
        </div>
        <div className="card finance-summary-card">
          <span>Kartalar bo‘sh limiti</span>
          <strong>{won(banks.reduce((sum, bank) => sum + positiveNumber(bank.available), 0))}</strong>
        </div>
      </div>
      {banks.length === 0 ? <EmptyState /> : (
        <ul className="list finance-list">
          {banks.map((bank, index) => {
            const kind = typeof bank.kind === "string" ? bank.kind : "";
            const cards = Array.isArray(bank.cards) ? bank.cards as Record<string, unknown>[] : [];
            return (
              <li key={String(bank.id ?? index)}>
                <div className="card finance-card">
                  <strong>{typeof bank.bank === "string" ? bank.bank : "Bank"}</strong>
                  <span className="row-sub">{kind === "credit" ? "Kredit" : "Debet"} · {companyName(bank)}</span>
                  <dl className="goods-facts">
                    <div className="goods-fact"><dt>Limit</dt><dd>{won(numberValue(bank.limit_krw))}</dd></div>
                    <div className="goods-fact"><dt>Balans</dt><dd>{won(numberValue(bank.balance))}</dd></div>
                    <div className="goods-fact"><dt>Bo‘sh limit</dt><dd>{won(numberValue(bank.available))}</dd></div>
                  </dl>
                  {cards.map((card, cardIndex) => (
                    <p className="finance-card-line" key={String(card.id ?? cardIndex)}>
                      •••• {String(card.suffix ?? "")} · {typeof card.holder === "string" ? card.holder : ""}
                    </p>
                  ))}
                  {canPay ? (
                    <div className="goods-actions">
                      {kind === "credit" ? <Button variant="tinted" onClick={() => open("pay", bank)}>To‘lov kiritish</Button> : null}
                      {kind === "debit" ? <Button variant="tinted" onClick={() => open("deposit", bank)}>Pul tashlash</Button> : null}
                    </div>
                  ) : null}
                  {canEdit ? <Button variant="plain" onClick={() => open("edit_bank", bank)}>Tahrirlash</Button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ActionSheet
        open={action !== null}
        title={action?.cmd === "pay" ? "To‘lov kiritish" : action?.cmd === "deposit" ? "Pul tashlash" : "Bankni tahrirlash"}
        fields={action?.cmd === "edit_bank"
          ? [
              { name: "name", label: "Bank nomi", value: typeof action.bank.bank === "string" ? action.bank.bank : "" },
              { name: "limit", label: "Limit KRW", type: "number", value: numberValue(action.bank.limit_krw) },
              { name: "opening", label: "Boshlang‘ich qarz/balans", type: "number", value: numberValue(action.bank.opening) },
            ]
          : [
              { name: "amount", label: "Summa KRW", type: "number" },
              { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
            ]}
        busy={busy}
        error={error}
        onClose={() => setAction(null)}
        onSubmit={(values) => void submit(values)}
      />
    </>
  );
}

function ExpensesView({ data, sessionRight }: { data: ViewData; sessionRight: ReturnType<typeof useSession> }) {
  const expenses = Array.isArray(data.expenses) ? data.expenses as Record<string, unknown>[] : [];
  const center = data.expense_center as Record<string, unknown> | null;
  const companies = center && Array.isArray(center.companies) ? center.companies as Record<string, unknown>[] : [];
  const total = companies.reduce((sum, company) => sum + numberValue(company.total), 0);
  const canAdd = sessionRight.role === "admin" || sessionRight.role === "business" || sessionRight.rights.includes("expense_add");
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const open = () => {
    setRequestId(newRequestId());
    setError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setError(null);
    try {
      await api("action", {
        cmd: "expense",
        args: [values.company, values.payer, values.note, Number(values.amount), values.source, values.date],
        requestId,
      });
      setAction(false);
      showFinanceToast("✓ Saqlandi");
      window.location.reload();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="card finance-summary-card">
        <span>Tanlangan davrdagi jami xarajat</span>
        <strong>{won(total)}</strong>
      </div>
      {canAdd ? <Button onClick={open}>+ Yangi xarajat</Button> : null}
      {expenses.length === 0 ? <EmptyState /> : (
        <ul className="list finance-list">
          {expenses.map((expense, index) => (
            <li key={String(expense.id ?? index)} className="card finance-card">
              <strong>{won(numberValue(expense.amount))}</strong>
              <span className="row-sub">{typeof expense.note === "string" ? expense.note : ""} · {formatDate(expense.dt)}</span>
            </li>
          ))}
        </ul>
      )}
      <ActionSheet
        open={action}
        title="Yangi xarajat"
        fields={[
          { name: "company", label: "Kompaniya" },
          { name: "payer", label: "Kim to‘ladi" },
          { name: "note", label: "Izoh" },
          { name: "amount", label: "Summa KRW", type: "number" },
          { name: "source", label: "Manba", placeholder: "personal yoki company" },
          { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
        ]}
        busy={busy}
        error={error}
        onClose={() => setAction(false)}
        onSubmit={(values) => void submit(values)}
      />
    </>
  );
}

function CompaniesView({ data, sessionRight }: { data: ViewData; sessionRight: ReturnType<typeof useSession> }) {
  const companies = Array.isArray(data.company_center && (data.company_center as Record<string, unknown>).companies)
    ? ((data.company_center as Record<string, unknown>).companies as Record<string, unknown>[])
    : [];
  const [action, setAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState("");
  const canCompany = sessionRight.role === "admin";
  const open = () => {
    setRequestId(newRequestId());
    setError(null);
    setAction(true);
  };
  const submit = async (values: Record<string, string>) => {
    setBusy(true);
    setError(null);
    try {
      await api("action", { cmd: "companypay", args: [values.company, Number(values.amount), values.date, values.note], requestId });
      setAction(false);
      showFinanceToast("✓ Saqlandi");
      window.location.reload();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {companies.map((company, index) => (
        <div className="card finance-card" key={String(company.id ?? index)}>
          <strong>{typeof company.name === "string" ? company.name : "Kompaniya"}</strong>
          <dl className="goods-facts">
            <div className="goods-fact"><dt>Qoldiq</dt><dd>{won(numberValue(company.debt))}</dd></div>
            <div className="goods-fact"><dt>Xaridlar</dt><dd>{won(numberValue(company.monthly))}</dd></div>
            <div className="goods-fact"><dt>To‘lovlar</dt><dd>{won(numberValue(company.paid))}</dd></div>
          </dl>
        </div>
      ))}
      {canCompany ? <Button variant="tinted" onClick={open}>+ Kompaniyaga to‘lov</Button> : null}
      <ActionSheet
        open={action}
        title="Kompaniya bilan hisob-kitob"
        fields={[
          { name: "company", label: "Kompaniya" },
          { name: "amount", label: "Summa KRW", type: "number" },
          { name: "date", label: "Sana", placeholder: "YYYY-MM-DD" },
          { name: "note", label: "Izoh" },
        ]}
        busy={busy}
        error={error}
        onClose={() => setAction(false)}
        onSubmit={(values) => void submit(values)}
      />
    </>
  );
}

function ProfitView({ data }: { data: ViewData }) {
  const profit = data.profit as Record<string, unknown> | null;
  const companies = profit && Array.isArray(profit.companies) ? profit.companies as Record<string, unknown>[] : [];
  return (
    <>
      <div className="card finance-summary-card">
        <span>Jami foyda / zarar</span>
        <strong>{won(numberValue(profit?.profit))}</strong>
      </div>
      {companies.map((company, index) => (
        <div className="card finance-card" key={String(company.name ?? index)}>
          <strong>{typeof company.name === "string" ? company.name : "Kompaniya"}</strong>
          <span className="row-sub">{won(numberValue(company.profit))}</span>
        </div>
      ))}
    </>
  );
}

function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function positiveNumber(value: unknown): number {
  const number = numberValue(value);
  return number > 0 ? number : 0;
}

function readStored(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeStored(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* no-op */ }
}
function showFinanceToast(text: string): void {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = text;
  document.body.appendChild(toast);
  window.setTimeout(() => toast.remove(), 2400);
}
