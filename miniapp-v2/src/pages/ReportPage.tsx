import { useEffect, useState } from "react";

import { api } from "../api";
import { PageHead } from "../components/PageHead";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { ErrorState, LoadingState } from "../components/States";
import { messageOf, usd, won } from "../format";
import { useSession } from "../session";

export function ReportPage() {
  const session = useSession();
  const [period, setPeriod] = useState("month");
  const [data, setData] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const range = periodRange(period);
    void Promise.all([
      api<unknown>("view", { view: "home", start: range.start, end: range.end }).catch(() => null),
      api<unknown>("view", { view: "expense_center", start: range.start, end: range.end }).catch(() => null),
      api<unknown>("view", { view: "profit", start: range.start, end: range.end }).catch(() => null),
      api<unknown>("view", { view: "company_center", start: range.start, end: range.end }).catch(() => null),
      api<unknown>("view", { view: "customers" }).catch(() => null),
    ]).then(([home, expenses, profit, companies, customers]) => {
      if (!cancelled) setData({ home, expenses, profit, companies, customers });
    }).catch((loadError: unknown) => {
      if (!cancelled) setError(messageOf(loadError));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [period]);

  const owner = session.role === "admin" || session.role === "business";
  const cards: { title: string; value: string; zero: boolean }[] = [];
  const fxSummary =
    data.profit && typeof data.profit === "object" && (data.profit as Record<string, unknown>).fx_summary
      ? ((data.profit as Record<string, unknown>).fx_summary as Record<string, unknown>)
      : null;
  if (owner || session.rights.includes("profit_read")) {
    const settledProfit = numberValue((data.profit as Record<string, unknown>)?.profit);
    const fxGross = fxSummary ? numberValue(fxSummary.gross_profit_krw) : 0;
    const shownProfit = settledProfit !== 0 ? settledProfit : fxGross;
    cards.push({ title: "Foyda / zarar (FX)", value: won(shownProfit), zero: shownProfit === 0 });
    if (fxSummary && numberValue(fxSummary.total_sales_usd_cents) > 0) {
      const salesUsd = numberValue(fxSummary.total_sales_usd_cents);
      const salesKrw = numberValue(fxSummary.total_sales_krw);
      const avgFx = numberValue(fxSummary.avg_fx_rate);
      cards.push({
        title: "Sotuvlar (USD / KRW)",
        value: `${usd(salesUsd)} · ${won(salesKrw)}`,
        zero: false,
      });
      if (avgFx > 0) {
        cards.push({
          title: "O‘rtacha kurs",
          value: `1 $ = ${won(Math.round(avgFx))}`,
          zero: false,
        });
      }
      const recvUsd = numberValue(fxSummary.receivable_usd_cents);
      if (recvUsd > 0) {
        cards.push({
          title: "Davr nasiyasi",
          value: `${usd(recvUsd)} · ${won(numberValue(fxSummary.receivable_krw))}`,
          zero: false,
        });
      }
    }
  }
  if (owner || session.rights.includes("expenses")) {
    const value = expenseTotal(data.expenses);
    cards.push({ title: "Xarajatlar", value: won(value), zero: value === 0 });
  }
  // Purchases and company balance come from owner-only views; operations never receives them.
  if (owner) {
    const home = data.home && typeof data.home === "object" ? (data.home as Record<string, unknown>) : {};
    const value = numberValue(home.purchases ?? home.period_purchases);
    cards.push({ title: "Xaridlar", value: homePurchases(data.home), zero: value === 0 });
    const debt = companyDebt(data.companies);
    cards.push({ title: "Kompaniya qoldig‘i", value: won(debt), zero: debt === 0 });
  }
  if (owner || session.rights.includes("sales_read")) {
    const debt = customerDebt(data.customers);
    cards.push({ title: "Mijozlar qarzi", value: usd(debt), zero: debt === 0 });
  }
  const noAccess = !owner && cards.length === 0;
  const allZero = !owner && cards.length > 0 && cards.every((card) => card.zero);
  return (
    <section className="section">
      <PageHead title="Moliyaviy hisobot" back />
      <SegmentedTabs
        tabs={[{ id: "month", label: "Shu oy" }, { id: "prev", label: "O‘tgan oy" }]}
        active={period}
        onSelect={setPeriod}
      />
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={() => setPeriod(period)} /> : (
        <>
          {noAccess ? (
            <p className="note">Bu bo‘lim ma’lumotlari faqat rahbar va biznes roli uchun ochiq. Sizga ruxsat berilgan hisobotlar yo‘q.</p>
          ) : (
            <>
              {allZero ? <p className="note">Bu davr uchun sizga ko‘rinadigan ma’lumot yo‘q yoki barcha ko‘rsatkichlar nol. Batafsil hisobotlar rahbar va biznes roli uchun ochiq.</p> : null}
              {cards.map((card) => <ReportCard key={card.title} title={card.title} value={card.value} />)}
            </>
          )}
        </>
      )}
    </section>
  );
}

function ReportCard({ title, value }: { title: string; value: string }) {
  return <div className="card finance-card"><span className="row-sub">{title}</span><strong>{value}</strong></div>;
}

function periodRange(period: string): { start: string; end: string } {
  const now = new Date();
  const start = period === "prev" ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const end = period === "prev" ? new Date(now.getFullYear(), now.getMonth(), 0) : now;
  const format = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return { start: format(start), end: format(end) };
}
function numberValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function expenseTotal(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const companies = (value as Record<string, unknown>).companies;
  return Array.isArray(companies) ? companies.reduce((sum, company) => sum + numberValue((company as Record<string, unknown>).total), 0) : 0;
}
function homePurchases(value: unknown): string {
  if (!value || typeof value !== "object") return won(0);
  const record = value as Record<string, unknown>;
  return won(numberValue(record.purchases ?? record.period_purchases));
}
function companyDebt(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const companies = (value as Record<string, unknown>).companies;
  return Array.isArray(companies) ? companies.reduce((sum, company) => sum + positiveNumber((company as Record<string, unknown>).debt), 0) : 0;
}
function customerDebt(value: unknown): number {
  return Array.isArray(value) ? value.reduce((sum, customer) => sum + positiveNumber((customer as Record<string, unknown>).balance), 0) : 0;
}
function positiveNumber(value: unknown): number {
  const number = numberValue(value);
  return number > 0 ? number : 0;
}
