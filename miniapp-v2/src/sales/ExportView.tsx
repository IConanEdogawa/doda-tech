import { useState } from "react";

import { action as runAction, newRequestId } from "../api";
import { SheetForm, dollars, idText, isRec, num, recs, showToast, str, today, type Rec, type SheetField, type SheetValues } from "../components/SheetForm";
import { EmptyState } from "../components/States";
import { Button } from "../components/ui";
import { formatDate, messageOf, usd, won } from "../format";

type Pending = { cmd: string; title: string; fields: SheetField[]; hint?: string; build: (values: SheetValues) => unknown[] | string };

/** Runs one backend action with a stable requestId per sheet opening (new id if the payload changed after an error). */
export function useRunner(onDone: () => void) {
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState<{ id: string; key: string }>({ id: "", key: "" });
  const open = (next: Pending) => {
    setIds({ id: newRequestId(), key: "" });
    setError(null);
    setPending(next);
  };
  const submit = async (values: SheetValues) => {
    if (!pending) return;
    const built = pending.build(values);
    if (typeof built === "string") {
      setError(built);
      return;
    }
    const key = JSON.stringify([pending.cmd, built]);
    const requestId = ids.key && ids.key !== key ? newRequestId() : ids.id;
    setIds({ id: requestId, key });
    setBusy(true);
    setError(null);
    try {
      await runAction(pending.cmd, built, requestId);
      setPending(null);
      showToast("✓ Saqlandi");
      onDone();
    } catch (actionError: unknown) {
      setError(messageOf(actionError));
    } finally {
      setBusy(false);
    }
  };
  const sheet = (
    <SheetForm
      open={pending !== null}
      title={pending?.title ?? ""}
      fields={pending?.fields ?? []}
      hint={pending?.hint}
      busy={busy}
      error={error}
      onClose={() => setPending(null)}
      onSubmit={(values) => void submit(values)}
    />
  );
  return { open, sheet, busy };
}

export function ExportView({ data, canManage }: { data: unknown; canManage: boolean }) {
  const record = isRec(data) ? data : {};
  const batches = Array.isArray(data) ? recs(data) : recs(record.batches);
  const legacy = recs(record.legacy);
  const runner = useRunner(() => window.location.reload());
  const manage = canManage && record.can_manage !== false;

  return (
    <>
      {batches.length === 0 ? <EmptyState title="Hozircha eksport sotuvlari yo‘q." /> : (
        <ul className="list sales-list">
          {batches.map((batch, index) => (
            <li key={idText(batch.id) || index}>
              <BatchCard batch={batch} manage={manage} open={runner.open} />
            </li>
          ))}
        </ul>
      )}
      {legacy.length ? (
        <details className="card sales-card">
          <summary>Avvalgi sotuvlar ({legacy.length})</summary>
          {legacy.map((item, index) => (
            <div key={idText(item.id) || index} className="sales-line">
              <span>{str(item.model)} · {str(item.customer)}</span>
              <span className="row-sub">{formatDate(item.dt)} · {num(item.qty)} dona · {usd(num(item.usd_cents))} / dona</span>
            </div>
          ))}
        </details>
      ) : null}
      {runner.sheet}
    </>
  );
}

function BatchCard({ batch, manage, open }: { batch: Rec; manage: boolean; open: (pending: Pending) => void }) {
  const lines = recs(batch.lines);
  const receipts = recs(batch.receipts);
  const results = recs(batch.results);
  const changed = batch.changed === true;

  const editLine = (line: Rec) => {
    const correction = isRec(line.correction) ? line.correction : {};
    const qty = num(line.active_qty);
    open({
      cmd: "sales_edit_line",
      title: "Sotuvni tuzatish · " + str(line.model),
      fields: [
        correction.quantity === true
          ? { name: "qty", label: "Soni", type: "number", value: qty }
          : { name: "qty", label: "Soni (o‘zgartirib bo‘lmaydi)", type: "select", options: [{ value: String(qty), label: String(qty) }] },
        { name: "price", label: "Dona narxi USD", type: "number", value: (num(line.usd_cents) / 100).toFixed(2) },
        { name: "reason", label: "Sabab" },
      ],
      // [sale, version, qty, price USD, reason]
      build: (values) => {
        const price = dollars(values.price);
        if (!price) return "Narxni to‘g‘ri kiriting.";
        if (!(Number(values.qty) > 0)) return "Sonini to‘g‘ri kiriting.";
        return [idText(line.sale), str(correction.version), values.qty, price, values.reason];
      },
    });
  };

  const exchange = (receipt: Rec) => open({
    cmd: "export_exchange",
    title: "Wonga almashtirish · " + usd(num(receipt.amount)),
    fields: [
      { name: "won", label: "Haqiqiy tushgan KRW", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    // [payment, actual KRW, date]
    build: (values) => [idText(receipt.payment), values.won, values.date],
  });

  const costs = () => open({
    cmd: "export_costs",
    title: "Haqiqiy cargo va xarajat · #" + idText(batch.id),
    fields: [
      { name: "cargo", label: "Cargo KRW", type: "number", value: batch.cargo_krw == null ? "" : num(batch.cargo_krw) },
      { name: "other", label: "Boshqa xarajat KRW (yo‘q bo‘lsa 0)", type: "number", value: batch.other_krw == null ? 0 : num(batch.other_krw) },
      { name: "note", label: "Izoh (takror hisoblamang)", value: str(batch.cost_note) || "Yakuniy xarajat" },
    ],
    // [batch, cargo KRW, other KRW, note]
    build: (values) => [idText(batch.id), values.cargo, values.other, values.note],
  });

  return (
    <details className="card sales-card">
      <summary><strong>{str(batch.name) || "Mijoz"}</strong> · #{idText(batch.id)} · {usd(num(batch.total))}</summary>
      <span className="row-sub">{formatDate(batch.dt)}{batch.quote_rate ? " · Hisob kursi: " + str(batch.quote_rate) : ""}</span>
      <span>Qolgan qarz: <strong>{usd(num(batch.balance))}</strong></span>
      <span className="row-sub">Qabul qilingan: {usd(num(batch.paid))} · Wonga aylangan: {won(num(batch.krw))}</span>
      {num(batch.unconverted) ? <span className="row-sub">Almashtirilmagan: {usd(num(batch.unconverted))}</span> : null}

      <div className="sales-block">
        <strong>Mahsulotlar</strong>
        {lines.map((line, index) => {
          const correction = isRec(line.correction) ? line.correction : {};
          return (
            <div key={idText(line.sale) || index} className="sales-line">
              <span>{str(line.model)} · {num(line.active_qty)} dona</span>
              <span className="row-sub">
                {str(line.company_name)} · {usd(num(line.usd_cents))} / dona · {num(line.weight_g) / 1000} kg · {usd(num(line.tariff_cents))}/kg
              </span>
              <span className="row-sub">Taklif: {usd(num(line.offer_cents))}</span>
              {manage && correction.edit === true ? (
                <Button variant="tinted" size="s" onClick={() => editLine(line)}>⋯ Tahrirlash</Button>
              ) : null}
            </div>
          );
        })}
      </div>

      {changed ? (
        <span className="row-sub">Eski bot orqali sotuv o‘zgargan. Yakuniy hisob bloklangan.</span>
      ) : (
        <>
          {num(batch.balance) > 0 ? <span className="row-sub">To‘lovni Mijozlar bo‘limidan kiriting.</span> : null}
          {receipts.length ? (
            <div className="sales-block">
              <strong>To‘lovlar</strong>
              {receipts.map((receipt, index) => (
                <div key={idText(receipt.payment) || index} className="sales-line">
                  <span>{formatDate(receipt.dt)} · {usd(num(receipt.amount))}</span>
                  {receipt.won == null ? (
                    manage ? <Button variant="tinted" size="s" onClick={() => exchange(receipt)}>Wonga almashtirish</Button> : <span className="row-sub">Wonga almashtirilmagan</span>
                  ) : (
                    <span className="row-sub">
                      {won(num(receipt.won))} · Kurs: {num(receipt.amount) ? (num(receipt.won) / (num(receipt.amount) / 100)).toFixed(2) : "—"} · {formatDate(receipt.exchange_dt)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ) : null}
          <span className="row-sub">Cargo: {batch.cargo_krw == null ? "kiritilmagan" : won(num(batch.cargo_krw))}</span>
          <span className="row-sub">Boshqa xarajat: {batch.other_krw == null ? "kiritilmagan" : won(num(batch.other_krw))}</span>
          {manage ? <Button variant="tinted" onClick={costs}>Haqiqiy cargo va xarajat</Button> : null}
          {batch.ready === true ? (
            <div className="sales-block">
              <strong>Foyda / zarar: {won(num(batch.profit))}</strong>
              {results.map((result, index) => (
                <div key={index} className="sales-line">
                  <span>{str(result.company)} · {won(num(result.profit))}</span>
                  <span className="row-sub">
                    Tushum {won(num(result.revenue))} · Tannarx {won(num(result.cost))} · Cargo {won(num(result.cargo))} · Boshqa {won(num(result.other))}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <span className="row-sub">Yakuniy foyda uchun to‘lov, kurs va haqiqiy xarajatlar to‘liq kiritilishi kerak. QQS hisoblanmaydi.</span>
          )}
        </>
      )}
    </details>
  );
}
