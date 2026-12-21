import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { action as runAction, api, newRequestId } from "../api";
import { MonthPill, PageHead } from "../components/PageHead";
import { SegmentedTabs } from "../components/SegmentedTabs";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { SheetForm, idText, isRec, num, recs, showToast, str, today, type SheetField, type Rec } from "../components/SheetForm";
import { Button } from "../components/ui";
import { formatDate, messageOf, usd, won } from "../format";
import { companyName } from "../goods/api-types";
import { useSession } from "../session";
import type { Session } from "../access";
import "../finance.css";

type FinanceTab = "banks" | "expenses" | "companies" | "profit";

const FINANCE_TITLE: Record<FinanceTab, string> = {
  banks: "Karta va limit",
  expenses: "Xarajatlar",
  companies: "Kompaniyalar",
  profit: "Foyda / zarar",
};
type ViewData = Record<string, unknown>;
type Period = { start: string; end: string };

const isOwner = (session: Session) => session.role === "admin" || session.role === "business";
const ALL = "Barchasi";

export function FinancePage() {
  const session = useSession();
  const { featureId } = useParams();
  const owner = isOwner(session);
  const tabs = useMemo(() => {
    const items: { id: FinanceTab; label: string }[] = [];
    if (owner || session.rights.some((right) => right.startsWith("bank"))) items.push({ id: "banks", label: "Banklar" });
    if (owner || session.rights.some((right) => right.startsWith("expense"))) items.push({ id: "expenses", label: "Xarajatlar" });
    // company_center is only available to admin/business.
    if (owner) items.push({ id: "companies", label: "Kompaniyalar" });
    if (owner || session.rights.includes("profit_read")) items.push({ id: "profit", label: "Foyda" });
    return items;
  }, [session, owner]);
  const navigate = useNavigate();
  const fromUrl: FinanceTab | null =
    featureId === "companies" && !owner ? null
    : featureId && tabs.some((tab) => tab.id === featureId) ? (featureId as FinanceTab)
    : null;
  const [chosen, setActive] = useState<FinanceTab>(() => {
    if (fromUrl) return fromUrl;
    const stored = readStored("doda-finance-tab");
    return tabs.some((tab) => tab.id === stored) ? (stored as FinanceTab) : tabs[0]?.id ?? "banks";
  });
  // The URL decides the sub-tab, so menu links (/moliya/banks, /moliya/companies…) open the right one.
  const active: FinanceTab = fromUrl ?? (tabs.some((tab) => tab.id === chosen) ? chosen : tabs[0]?.id ?? "banks");
  const [period, setPeriod] = useState<Period>(() => monthPeriod(0));
  const [data, setData] = useState<ViewData>({});
  const [summary, setSummary] = useState<ViewData>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const views: Record<FinanceTab, string[]> = {
      banks: ["banks", "customers", "company_list"],
      expenses: ["expenses", "expense_center", "expense_balance"],
      companies: ["company_center"],
      profit: ["profit"],
    };
    void Promise.all(views[active].map((view) => api<unknown>("view", { view, start: period.start, end: period.end }).catch(() => null)))
      .then((results) => {
        if (cancelled) return;
        const next = Object.fromEntries(views[active].map((view, index) => [view, results[index]]));
        if (views[active].every((_, index) => results[index] === null)) setError("Ma’lumotni yuklab bo‘lmadi.");
        setData(next);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [active, reload, period]);

  // Moliya summary: company debt, profit and reminders (owner only; other roles get 403 on these views).
  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    void Promise.all(
      ["company_center", "profit", "customers", "banks"].map((view) => api<unknown>("view", { view, start: period.start, end: period.end }).catch(() => null)),
    ).then(([companies, profit, customers, banks]) => {
      if (!cancelled) setSummary({ companies, profit, customers, banks });
    });
    return () => {
      cancelled = true;
    };
  }, [owner, period, reload]);

  if (tabs.length === 0) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;

  const select = (tab: FinanceTab) => {
    setActive(tab);
    writeStored("doda-finance-tab", tab);
    navigate("/moliya/" + tab, { replace: true });
  };
  const deniedCompanies = featureId === "companies" && !owner;

  return (
    <section className="section">
      <PageHead title={FINANCE_TITLE[active]} back right={<MonthPill />} />
      {owner ? <FinanceSummary data={summary} /> : null}
      <SegmentedTabs tabs={tabs} active={active} onSelect={(id) => select(id as FinanceTab)} />
      {deniedCompanies ? <EmptyState title="Bu bo‘limga ruxsat yo‘q." /> : null}
      {active === "expenses" || active === "profit" ? <PeriodPicker period={period} onChange={setPeriod} /> : null}
      {loading ? <LoadingState /> : error ? <ErrorState message={error} onRetry={refresh} /> : (
        <>
          {active === "banks" ? <BanksView data={data} session={session} refresh={refresh} summary={owner ? summary : null} /> : null}
          {active === "expenses" ? <ExpensesView data={data} session={session} period={period} refresh={refresh} /> : null}
          {active === "companies" && owner ? <CompaniesView data={data} session={session} refresh={refresh} /> : null}
          {active === "profit" ? <ProfitView data={data} /> : null}
        </>
      )}
    </section>
  );
}

function FinanceSummary({ data }: { data: ViewData }) {
  const companies = isRec(data.companies) ? recs(data.companies.companies) : [];
  const debt = companies.reduce((sum, company) => sum + Math.max(0, num(company.debt)), 0);
  const profit = isRec(data.profit) ? data.profit.profit : undefined;
  const customers = Array.isArray(data.customers) ? recs(data.customers) : [];
  const banks = Array.isArray(data.banks) ? recs(data.banks) : [];
  const loaded = data.companies != null || data.profit != null;
  const reminders: string[] = [];
  const topDebtor = customers.filter((customer) => num(customer.balance) > 0).sort((a, b) => num(b.balance) - num(a.balance))[0];
  if (topDebtor) reminders.push((str(topDebtor.name) || "Mijoz") + " · " + usd(num(topDebtor.balance)) + " qarz");
  for (const bank of banks) {
    const limit = num(bank.limit_krw);
    if (bank.kind === "credit" && limit > 0 && num(bank.available) / limit < 0.2) {
      reminders.push((str(bank.bank) || "Bank") + " · limiti kam qoldi (" + won(num(bank.available)) + ")");
    }
  }
  if (!loaded) return null;
  return (
    <>
      <div className="finance-summary">
        <div className="card finance-summary-card">
          <span>Kompaniyalarga qarz</span>
          <strong>{won(debt)}</strong>
        </div>
        <div className="card finance-summary-card">
          <span>Foyda</span>
          <strong>{typeof profit === "number" ? won(profit) : "—"}</strong>
        </div>
      </div>
      {reminders.length > 0 ? (
        <div className="card finance-card">
          <strong>Eslatmalar</strong>
          {reminders.map((text) => <span className="row-sub" key={text}>• {text}</span>)}
        </div>
      ) : null}
    </>
  );
}

function PeriodPicker({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  const presets: [string, Period][] = [
    ["Shu oy", monthPeriod(0)],
    ["O‘tgan oy", monthPeriod(-1)],
    ["Shu yil", yearPeriod()],
  ];
  return (
    <div className="chips goods-companies" aria-label="Davr">
      {presets.map(([label, value]) => (
        <button
          type="button"
          key={label}
          className={value.start === period.start && value.end === period.end ? "chip chip-toggle is-active" : "chip chip-toggle"}
          onClick={() => onChange(value)}
        >
          {label}
        </button>
      ))}
      <span className="row-sub">{period.start} — {period.end}</span>
    </div>
  );
}

function CompanyChips({ names, value, onChange }: { names: string[]; value: string; onChange: (name: string) => void }) {
  if (names.length === 0) return null;
  return (
    <div className="chips goods-companies" aria-label="Kompaniya">
      {[ALL, ...names].map((name) => (
        <button type="button" key={name} className={name === value ? "chip chip-toggle is-active" : "chip chip-toggle"} onClick={() => onChange(name)}>
          {name}
        </button>
      ))}
    </div>
  );
}

type Sheet = {
  title: string;
  cmd?: string;
  fields: SheetField[];
  hint?: string;
  build: (values: Record<string, string>) => unknown[];
  submitLabel?: string;
  deleteCmd?: string;
  deleteArgs?: unknown[];
  deleteText?: string;
  doneText?: string;
};

/** One sheet for all finance actions; keeps the same requestId while the same payload is retried. */
function useSheetRunner(refresh: () => void) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState({ id: "", key: "" });
  const open = (next: Sheet) => {
    setIds({ id: newRequestId(), key: "" });
    setError(null);
    setSheet(next);
  };
  const remove = async () => {
    if (!sheet?.deleteCmd) return;
    setBusy(true);
    setError(null);
    try {
      await runAction(sheet.deleteCmd, sheet.deleteArgs ?? [], newRequestId());
      setSheet(null);
      showToast("✓ O‘chirildi");
      refresh();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  const submit = async (values: Record<string, string>) => {
    if (!sheet?.cmd) return;
    const args = sheet.build(values);
    const key = sheet.cmd + JSON.stringify(args);
    const requestId = ids.key && ids.key !== key ? newRequestId() : ids.id;
    setIds({ id: requestId, key });
    setBusy(true);
    setError(null);
    try {
      await runAction(sheet.cmd, args, requestId);
      setSheet(null);
      showToast(sheet.doneText ?? "✓ Saqlandi");
      refresh();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  const element = (
    <SheetForm
      open={sheet !== null}
      title={sheet?.title ?? ""}
      submitLabel={sheet?.submitLabel}
      fields={sheet?.fields ?? []}
      hint={sheet?.hint}
      busy={busy}
      error={error}
      onClose={() => setSheet(null)}
      onSubmit={(values) => void submit(values)}
      onDelete={sheet?.deleteCmd ? () => void remove() : undefined}
      deleteText={sheet?.deleteText}
    />
  );
  return { open, element, isOpen: sheet !== null };
}

const SOURCE_OPTIONS = [
  { value: "personal", label: "Xodim to‘lagan" },
  { value: "company", label: "Kompaniya to‘lagan" },
];

function BanksView({ data, session, refresh, summary }: { data: ViewData; session: Session; refresh: () => void; summary: ViewData | null }) {
  const banks = Array.isArray(data.banks) ? recs(data.banks) : [];
  const customers = Array.isArray(data.customers) ? recs(data.customers) : [];
  const owner = isOwner(session);
  const canPay = owner || session.rights.includes("bank_pay");
  const canEdit = owner || session.rights.includes("bank_edit");
  const [company, setCompany] = useState(ALL);
  const [params, setParams] = useSearchParams();
  const runner = useSheetRunner(refresh);

  const allCompanies = Array.isArray(data.company_list) ? recs(data.company_list) : [];
  const names = [...new Set([
    ...allCompanies.map((item) => str(item.name)),
    ...banks.map((bank) => companyName(bank) || str(bank.company)),
  ].filter(Boolean))];
  const shown = company === ALL ? banks : banks.filter((bank) => (companyName(bank) || str(bank.company)) === company);
  const companyOptions = allCompanies.length > 0
    ? allCompanies.map((item) => ({ value: idText(item.id), label: str(item.name) }))
    : bankCompanies(banks);

  const openBank = () => runner.open({
    title: "Bank qo‘shish",
    cmd: "bank",
    fields: [
      { name: "company", label: "Kompaniya", type: "select", options: companyOptions },
      { name: "bank", label: "Bank" },
      { name: "kind", label: "Turi", type: "select", options: [{ value: "credit", label: "Kredit" }, { value: "debit", label: "Debet" }] },
      { name: "limit", label: "Limit KRW (debet uchun 0)", type: "number", value: 0 },
      { name: "opening", label: "Boshlang‘ich qarz/balans", type: "number", value: 0 },
    ],
    build: (v) => [v.company, v.bank, v.kind, v.limit, v.opening],
  });
  const openCard = () => runner.open({
    title: "Karta qo‘shish",
    cmd: "card",
    fields: [
      { name: "bank", label: "Bank", type: "select", options: banks.filter((bank) => bank.id != null).map((bank) => ({ value: idText(bank.id), label: (companyName(bank) ? companyName(bank) + " / " : "") + str(bank.bank) })) },
      { name: "holder", label: "Egasi" },
      { name: "prefix", label: "Birinchi 8 raqam" },
      { name: "suffix", label: "Oxirgi 4 raqam" },
    ],
    build: (v) => [v.bank, v.holder, v.prefix.trim(), v.suffix.trim()],
  });
  const openPay = (bank: Rec) => runner.open({
    title: bank.kind === "credit" ? "To‘lov kiritish" : "Pul tashlash",
    cmd: bank.kind === "credit" ? "pay" : "deposit",
    fields: [
      { name: "amount", label: "Summa KRW", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    build: (v) => [bank.id, v.amount, v.date],
  });
  const openEdit = (bank: Rec) => runner.open({
    title: "Bankni tahrirlash",
    cmd: "edit_bank",
    fields: [
      { name: "name", label: "Bank nomi", value: str(bank.bank) },
      { name: "limit", label: "Limit KRW", type: "number", value: num(bank.limit_krw) },
      { name: "opening", label: "Boshlang‘ich qarz/balans", type: "number", value: num(bank.opening) },
    ],
    build: (v) => [bank.id, v.name, v.limit, v.opening],
    deleteCmd: "delete_bank",
    deleteArgs: [bank.id],
    deleteText: "Bu bank o‘chirilsinmi? Faqat kartasi va operatsiyasi yo‘q bank o‘chiriladi.",
  });
  const openEditCard = (card: Rec) => runner.open({
    title: "Kartani tahrirlash",
    cmd: "edit_card",
    fields: [
      { name: "holder", label: "Egasi", value: str(card.holder) },
      { name: "prefix", label: "Birinchi 8 raqam", value: str(card.prefix) },
      { name: "suffix", label: "Oxirgi 4 raqam", value: str(card.suffix) },
    ],
    build: (v) => [card.id, v.holder, v.prefix.trim(), v.suffix.trim()],
    deleteCmd: "delete_card",
    deleteArgs: [card.id],
    deleteText: "Bu karta o‘chirilsinmi? Faqat buyurtmasi va operatsiyasi yo‘q karta o‘chiriladi.",
  });

  // Quick action from Home: open the payment sheet on the first payable credit bank.
  useEffect(() => {
    if (params.get("open") !== "pay" || !canPay || banks.length === 0) return;
    const target = banks.find((bank) => bank.kind === "credit" && bank.id != null) ?? banks.find((bank) => bank.id != null);
    if (target) openPay(target);
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, banks.length]);

  const withLimit = banks.filter((bank) => bank.limit_krw != null || bank.available != null);
  const companyRows = summary && isRec(summary.companies) ? recs(summary.companies.companies) : [];
  const profitRows = summary && isRec(summary.profit) ? recs(summary.profit.companies) : [];
  const inScope = (name: string) => company === ALL || name === company;
  const scopedCompanies = companyRows.filter((item) => inScope(str(item.name)));
  const scopedProfit = profitRows.filter((item) => inScope(str(item.name)));
  const profitKnown = scopedProfit.some((item) => item.profit != null);
  const creditBanks = shown.filter((bank) => str(bank.kind) === "credit");
  const debitBanks = shown.filter((bank) => str(bank.kind) !== "credit");
  return (
    <>
      <CompanyChips names={names} value={company} onChange={setCompany} />
      <div className="card finance-card finance-company-figures">
        <strong>{company === ALL ? "Barcha kompaniyalar" : company}</strong>
        <dl className="goods-facts">
          {summary ? (
            <div className="goods-fact"><dt>Foyda</dt><dd>{profitKnown ? won(scopedProfit.reduce((sum, item) => sum + num(item.profit), 0)) : "—"}</dd></div>
          ) : null}
          {summary && companyRows.length > 0 ? (
            <div className="goods-fact"><dt>Kompaniyaga qarz</dt><dd>{won(scopedCompanies.reduce((sum, item) => sum + num(item.debt), 0))}</dd></div>
          ) : null}
          <div className="goods-fact"><dt>Karta limiti</dt><dd>{won(creditBanks.reduce((sum, bank) => sum + num(bank.limit_krw), 0))}</dd></div>
          <div className="goods-fact"><dt>Bo‘sh limit</dt><dd>{won(creditBanks.reduce((sum, bank) => sum + num(bank.available), 0))}</dd></div>
          <div className="goods-fact"><dt>Pul (debet)</dt><dd>{won(debitBanks.reduce((sum, bank) => sum + num(bank.balance), 0))}</dd></div>
          {summary && companyRows.length > 0 ? (
            <div className="goods-fact"><dt>Xarid hajmi</dt><dd>{won(scopedCompanies.reduce((sum, item) => sum + num(item.gross) - num(item.refund), 0))}</dd></div>
          ) : null}
        </dl>
      </div>
      <div className="finance-summary finance-summary-single">
        {customers.length > 0 || owner ? (
          <div className="card finance-summary-card">
            <span>Mijozlar qarzi</span>
            <strong>{usd(customers.reduce((sum, item) => sum + Math.max(0, num(item.balance)), 0))}</strong>
          </div>
        ) : null}
      </div>
      {withLimit.length > 0 ? (
        <div className="card finance-card-limits">
          <strong>Kartalar limiti</strong>
          {shown.flatMap((bank, bankIndex) => {
            const cards = recs(bank.cards);
            const rows = cards.length > 0 ? cards : [bank];
            return rows.map((card, cardIndex) => (
              <div className="finance-limit-line" key={(idText(card.id) || str(bank.bank) || String(bankIndex)) + "-" + cardIndex}>
                <span>
                  {cards.length > 0
                    ? `${str(card.prefix)}•••• ${str(card.suffix)} · ${str(card.holder) || str(bank.bank)}`
                    : str(bank.bank) || "Bank"}
                </span>
                <strong>
                  Bo‘sh {won(num(card.available ?? bank.available))}
                  <span className="row-sub">Limit {won(num(card.limit_krw ?? bank.limit_krw))}</span>
                </strong>
              </div>
            ));
          })}
        </div>
      ) : null}
      {canEdit ? (
        <div className="goods-actions">
          {companyOptions.length > 0 ? <Button onClick={openBank}>+ Bank</Button> : null}
          {banks.some((bank) => bank.id != null) ? <Button variant="tinted" onClick={openCard}>+ Karta</Button> : null}
        </div>
      ) : null}
      {shown.length === 0 ? <EmptyState /> : (
        <ul className="list finance-list">
          {shown.map((bank, index) => {
            const kind = str(bank.kind);
            const cards = recs(bank.cards);
            const hasLimit = bank.limit_krw != null;
            return (
              <li key={idText(bank.id) || String(index)}>
                <div className="card finance-card">
                  <strong>{str(bank.bank) || "Bank"}</strong>
                  <span className="row-sub">{kind === "credit" ? "Kredit" : "Debet"} · {companyName(bank) || str(bank.company)}</span>
                  <dl className="goods-facts">
                    {hasLimit ? <div className="goods-fact"><dt>Limit</dt><dd>{won(num(bank.limit_krw))}</dd></div> : null}
                    <div className="goods-fact"><dt>{kind === "credit" ? "Qarzdorlik" : "Balans"}</dt><dd>{won(num(bank.balance))}</dd></div>
                    {bank.available != null ? <div className="goods-fact"><dt>{kind === "credit" ? "Bo‘sh limit" : "Balans"}</dt><dd>{won(num(bank.available))}</dd></div> : null}
                  </dl>
                  {cards.map((card, cardIndex) => (
                    <p className="finance-card-line" key={idText(card.id) || String(cardIndex)}>
                      {str(card.prefix)}•••• {str(card.suffix)} · {str(card.holder)}
                      {card.limit_krw != null || bank.limit_krw != null
                        ? ` · Limit ${won(num(card.limit_krw ?? bank.limit_krw))} · Bo‘sh ${won(num(card.available ?? bank.available))}`
                        : ""}
                      {canEdit && card.id != null ? <Button variant="plain" size="s" onClick={() => openEditCard(card)}>Tahrirlash</Button> : null}
                    </p>
                  ))}
                  {canPay && bank.id != null ? (
                    <div className="goods-actions">
                      <Button variant="tinted" onClick={() => openPay(bank)}>{kind === "credit" ? "To‘lov kiritish" : "Pul tashlash"}</Button>
                    </div>
                  ) : null}
                  {canEdit && bank.id != null && hasLimit ? <Button variant="plain" onClick={() => openEdit(bank)}>Bankni tahrirlash</Button> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {runner.element}
    </>
  );
}

/** Companies that can receive a new bank: owner banks carry numeric company id + company_name. */
function bankCompanies(banks: Rec[]): { value: string; label: string }[] {
  const map = new Map<string, string>();
  for (const bank of banks) {
    const id = bank.company_id ?? (typeof bank.company === "number" ? bank.company : undefined);
    if (id != null) map.set(String(id), companyName(bank) || String(id));
  }
  return [...map].map(([value, label]) => ({ value, label }));
}

function ExpensesView({ data, session, period, refresh }: { data: ViewData; session: Session; period: Period; refresh: () => void }) {
  const owner = isOwner(session);
  const list = Array.isArray(data.expenses) ? recs(data.expenses) : [];
  const center = isRec(data.expense_center) ? data.expense_center : null;
  const groups = center ? recs(center.companies) : [];
  const balance = Array.isArray(data.expense_balance) ? recs(data.expense_balance) : [];
  const canAdd = owner || session.rights.includes("expense_add");
  const canEdit = owner || session.rights.includes("expense_edit");
  const canReimburse = owner || session.rights.includes("expense_reimburse");
  const [company, setCompany] = useState(ALL);
  const [params, setParams] = useSearchParams();
  const runner = useSheetRunner(refresh);

  // Owner: entries from expense_center (period-filtered, with version). Staff: the expenses list filtered by period.
  const entries: (Rec & { companyLabel: string; companyId: string })[] = center
    ? groups.flatMap((group) => recs(group.entries).map((entry) => ({ ...entry, companyLabel: str(group.name), companyId: idText(group.id) })))
    : list
        .filter((entry) => {
          const day = str(entry.dt).slice(0, 10);
          return !day || (day >= period.start && day <= period.end);
        })
        .map((entry) => ({ ...entry, companyLabel: companyName(entry) || str(entry.company), companyId: "" }));
  const names = [...new Set([...entries.map((entry) => entry.companyLabel), ...groups.map((group) => str(group.name))].filter(Boolean))];
  const shown = company === ALL ? entries : entries.filter((entry) => entry.companyLabel === company);
  const total = center
    ? groups.reduce((sum, group) => sum + num(group.total), 0)
    : entries.reduce((sum, entry) => sum + num(entry.amount), 0);

  const companyOptions = groups.map((group) => ({ value: idText(group.id), label: str(group.name) }));

  const openAdd = () => runner.open(owner ? {
    title: "Yangi xarajat",
    cmd: "expense",
    fields: [
      { name: "company", label: "Kompaniya", type: "select", options: companyOptions },
      { name: "payer", label: "Kim to‘ladi" },
      { name: "note", label: "Izoh" },
      { name: "amount", label: "Summa KRW", type: "number" },
      { name: "source", label: "Manba", type: "select", options: SOURCE_OPTIONS },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    build: (v) => [v.company, v.payer, v.note, v.amount, v.source, v.date],
  } : {
    // Staff add their own expense: staff_expense [company id, description, amount, date].
    title: "Yangi xarajat",
    cmd: "staff_expense",
    fields: [
      { name: "company", label: "Kompaniya", type: "select", options: staffCompanyOptions(session) },
      { name: "note", label: "Izoh" },
      { name: "amount", label: "Summa KRW", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    build: (v) => [v.company, v.note, v.amount, v.date],
  });
  const openEdit = (entry: Rec) => runner.open({
    title: "Xarajatni tahrirlash",
    cmd: "edit_expense",
    fields: [
      { name: "person", label: "Kim to‘ladi", value: str(entry.person) },
      { name: "note", label: "Izoh", value: str(entry.description) },
      { name: "amount", label: "Summa KRW", type: "number", value: num(entry.amount) },
      { name: "source", label: "Manba", type: "select", options: entry.source === "company" ? [...SOURCE_OPTIONS].reverse() : SOURCE_OPTIONS },
      { name: "date", label: "Sana", type: "date", value: str(entry.dt).slice(0, 10) },
    ],
    build: (v) => [entry.id, entry.version, v.person, v.note, v.amount, v.source, v.date],
  });
  const openReimburse = (companyId: string, person: string, due: number) => runner.open({
    title: "Xodimga pul qaytarish",
    cmd: "reimburse",
    fields: [
      { name: "amount", label: "Summa KRW", type: "number", value: due > 0 ? due : "" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    build: (v) => [companyId, person, v.amount, v.date],
  });

  useEffect(() => {
    if (params.get("open") !== "expense" || !canAdd) return;
    openAdd();
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const staffOptions = staffCompanyOptions(session);
  const canAddNow = canAdd && (owner ? companyOptions.length > 0 : staffOptions.length > 0);

  return (
    <>
      <div className="card finance-summary-card">
        <span>Tanlangan davrdagi jami xarajat</span>
        <strong>{won(total)}</strong>
      </div>
      <CompanyChips names={names} value={company} onChange={setCompany} />
      {canAddNow ? <Button onClick={openAdd}>+ Yangi xarajat</Button> : null}
      {shown.length === 0 ? <EmptyState title="Tanlangan davrda xarajat yo‘q." /> : (
        <ul className="list finance-list">
          {shown.map((expense, index) => (
            <li key={idText(expense.id) || String(index)} className="card finance-card">
              <strong>{str(expense.description) || str(expense.note) || "Xarajat"}</strong>
              <span className="row-sub">{won(num(expense.amount))} · {formatDate(expense.dt)}</span>
              <span className="row-sub">
                {[expense.companyLabel, str(expense.person), expense.source === "personal" ? "Xodim to‘lagan" : expense.source === "company" ? "Kompaniya to‘lagan" : ""].filter(Boolean).join(" · ")}
              </span>
              {canEdit && expense.id != null && expense.version != null ? (
                <Button variant="plain" size="s" onClick={() => openEdit(expense)}>Tahrirlash</Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {groups.some((group) => recs(group.people).length > 0) ? (
        <section className="section">
          <h2 className="section-title">Xodimlar bilan hisob-kitob</h2>
          {groups.map((group) => recs(group.people).length === 0 ? null : (
            <div className="card finance-card" key={idText(group.id)}>
              <strong>{str(group.name)}</strong>
              {recs(group.people).map((person, index) => {
                const due = num(person.balance);
                return (
                  <div key={str(person.name) || String(index)}>
                    <span className="row-sub">{str(person.name)} · Shu davr: {won(num(person.period_spent ?? person.spent))} · Qaytarilgan: {won(num(person.period_returned ?? person.returned))}</span>
                    <span className="row-sub">Hozir to‘lanishi kerak: {won(due)}</span>
                    {canReimburse && due > 0 ? (
                      <Button variant="tinted" size="s" onClick={() => openReimburse(idText(group.id), str(person.name), due)}>Pul qaytarish</Button>
                    ) : null}
                  </div>
                );
              })}
              {recs(group.reimbursements).length > 0 ? (
                <span className="row-sub">Qaytarilgan pullar: {recs(group.reimbursements).map((item) => str(item.person) + " " + won(num(item.amount))).join(", ")}</span>
              ) : null}
            </div>
          ))}
        </section>
      ) : balance.length > 0 ? (
        <section className="section">
          <h2 className="section-title">Xodimlar bilan hisob-kitob</h2>
          {balance.map((item, index) => (
            <div className="card finance-card" key={String(index)}>
              <strong>{str(item.person)}</strong>
              <span className="row-sub">{str(item.company)} · Hozir to‘lanishi kerak: {won(num(item.balance))}</span>
              {canReimburse && num(item.balance) > 0 && item.company_id != null ? (
                <Button variant="tinted" size="s" onClick={() => openReimburse(idText(item.company_id), str(item.person), num(item.balance))}>Pul qaytarish</Button>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
      {runner.element}
    </>
  );
}

/** Staff company ids come from bootstrap initial (staff_home.companies). */
function staffCompanyOptions(session: Session): { value: string; label: string }[] {
  return (session.companies ?? []).map((company) => ({ value: idText(company.id), label: str(company.name) }));
}

function CompaniesView({ data, session, refresh }: { data: ViewData; session: Session; refresh: () => void }) {
  const center = isRec(data.company_center) ? data.company_center : null;
  const companies = center ? recs(center.companies) : [];
  const runner = useSheetRunner(refresh);
  if (!center) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  const options = companies.map((company) => ({ value: idText(company.id), label: str(company.name) }));
  const openPay = () => runner.open({
    title: "Kompaniyaga to‘lov",
    cmd: "companypay",
    fields: [
      { name: "company", label: "Kompaniya", type: "select", options },
      { name: "amount", label: "Summa KRW", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    build: (v) => [v.company, v.amount, v.date],
  });
  const openNew = () => runner.open({
    title: "Yangi kompaniya",
    cmd: "company",
    fields: [{ name: "name", label: "Nomi" }],
    build: (v) => [v.name],
  });
  const openEditCompany = (company: Rec) => runner.open({
    title: "Kompaniyani tahrirlash",
    cmd: "edit_company",
    fields: [{ name: "name", label: "Nomi", value: str(company.name) }],
    build: (v) => [company.id, v.name],
    deleteCmd: "delete_company",
    deleteArgs: [company.id],
    deleteText: "Bu kompaniya o‘chirilsinmi? Faqat banki, buyurtmasi va boshqa yozuvlari yo‘q kompaniya o‘chiriladi.",
  });
  const admin = session.role === "admin";
  return (
    <>
      <div className="goods-actions">
        {session.role === "admin" ? <Button onClick={openNew}>+ Kompaniya</Button> : null}
        {options.length > 0 ? <Button variant="tinted" onClick={openPay}>+ Kompaniyaga to‘lov</Button> : null}
      </div>
      {companies.length === 0 ? <EmptyState /> : companies.map((company, index) => (
        <div className="card finance-card" key={idText(company.id) || String(index)}>
          <strong>{str(company.name) || "Kompaniya"}</strong>
          <dl className="goods-facts">
            <div className="goods-fact"><dt>Shu oy xaridlari</dt><dd>{won(num(company.monthly))}</dd></div>
            <div className="goods-fact"><dt>Xaridlar (jami)</dt><dd>{won(num(company.gross))}</dd></div>
            <div className="goods-fact"><dt>Refundlar</dt><dd>{won(num(company.refund))}</dd></div>
            <div className="goods-fact"><dt>To‘lovlar</dt><dd>{won(num(company.paid))}</dd></div>
            <div className="goods-fact"><dt>Qolgan hisob</dt><dd>{won(num(company.debt))}</dd></div>
            <div className="goods-fact"><dt>Ombor</dt><dd>{num(company.stock)} dona</dd></div>
            <div className="goods-fact"><dt>Olinmagan</dt><dd>{num(company.pending)} dona</dd></div>
          </dl>
          {admin && company.id != null ? (
            <Button variant="plain" size="s" onClick={() => openEditCompany(company)}>Tahrirlash</Button>
          ) : null}
        </div>
      ))}
      {runner.element}
    </>
  );
}

function ProfitView({ data }: { data: ViewData }) {
  const profit = isRec(data.profit) ? data.profit : null;
  const companies = profit ? recs(profit.companies) : [];
  if (!profit) return <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  return (
    <>
      <div className="card finance-summary-card">
        <span>Jami foyda / zarar</span>
        <strong>{won(num(profit.profit))}</strong>
      </div>
      {companies.map((company, index) => (
        <div className="card finance-card" key={str(company.name) || String(index)}>
          <strong>{str(company.name) || "Kompaniya"}</strong>
          <span className="row-sub">{company.profit == null ? "—" : won(num(company.profit))}</span>
        </div>
      ))}
      {profit && isRec(profit.fx_summary) && Array.isArray(profit.fx_summary.companies)
        ? recs(profit.fx_summary.companies).map((company, index) => (
            <div className="card finance-card" key={"fx-" + (str(company.company) || String(index))}>
              <strong>{str(company.company) || "Kompaniya"} · FX</strong>
              <span className="row-sub">{won(num(company.profit_krw))}</span>
            </div>
          ))
        : null}
    </>
  );
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
function ymd(date: Date): string {
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}
export function monthPeriod(offset: number): Period {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = offset === 0 ? now : new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { start: ymd(start), end: ymd(end) };
}
function yearPeriod(): Period {
  const now = new Date();
  return { start: now.getFullYear() + "-01-01", end: ymd(now) };
}

function readStored(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function writeStored(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* no-op */ }
}
