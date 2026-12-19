import { useState } from "react";

import { FormSheet } from "../components/FormSheet";
import { dollars, idText, num, str, today, type Rec } from "../components/SheetForm";
import { Button } from "../components/ui";
import { usd, won } from "../format";

type Line = { lot: Rec; qty: string; weight: string; tariff: string; price: string; manual: boolean };

function specs(row: Rec): string {
  return ["cpu", "gpu", "ram", "ssd", "display"].map((key) => str(row[key])).filter(Boolean).join(" · ");
}

/** Same estimate as exportDraft() in miniapp/app.js: unit cost in USD + cargo per unit. */
function autoPrice(lot: Rec, line: Line, rate: number): number {
  const weight = Number(line.weight);
  const tariff = Number(line.tariff);
  const qty = num(lot.qty);
  if (!(rate > 0 && weight > 0 && tariff > 0 && qty > 0)) return 0;
  return Math.round((num(lot.cost) / qty / rate + weight * tariff) * 100) / 100;
}

/**
 * Structured replacement for the manual JSON field. Builds the same args as the old app:
 * [name, date, JSON [[lot id, qty, weight kg, cargo $/kg, auto price $, agreed price $], ...], rate].
 */
export function SaleSheet({
  open,
  stock,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  stock: Rec[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (args: unknown[]) => void;
}) {
  const [name, setName] = useState("");
  const [date, setDate] = useState(today());
  const [rate, setRate] = useState("");
  const [picked, setPicked] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const rateNumber = Number(rate);

  const update = (index: number, patch: Partial<Line>) =>
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));

  const addLine = () => {
    const lot = stock.find((item) => idText(item.id) === picked);
    if (!lot || lines.some((line) => line.lot.id === lot.id)) {
      setLocalError("Mahsulotni tanlang yoki avvalgi qatorni tahrirlang.");
      return;
    }
    setLocalError(null);
    setLines((current) => [...current, { lot, qty: "1", weight: "", tariff: "10", price: "", manual: false }]);
  };

  const priceOf = (line: Line) => (line.manual ? line.price : autoPrice(line.lot, line, rateNumber) ? autoPrice(line.lot, line, rateNumber).toFixed(2) : "");
  const total = lines.reduce((sum, line) => sum + (Number(line.qty) || 0) * Math.round((Number(priceOf(line)) || 0) * 100), 0);

  const submit = () => {
    if (!name.trim()) return setLocalError("Mijoz nomini kiriting.");
    if (!date) return setLocalError("Sanani kiriting.");
    if (!(rateNumber > 0)) return setLocalError("Kursni kiriting.");
    if (!lines.length) return setLocalError("Mahsulot tanlang.");
    const items: string[][] = [];
    for (const line of lines) {
      const qty = Number(line.qty);
      if (!Number.isInteger(qty) || qty <= 0) return setLocalError("Sonini to‘g‘ri kiriting.");
      if (qty > num(line.lot.available)) return setLocalError(str(line.lot.model) + ": omborda " + num(line.lot.available) + " dona bor.");
      if (!(Number(line.weight) > 0)) return setLocalError("Bir dona vaznini kiriting.");
      if (!(Number(line.tariff) >= 0) || !line.tariff.trim()) return setLocalError("Cargo tarifini kiriting.");
      const price = dollars(priceOf(line));
      if (!price) return setLocalError("Kelishilgan narxni kiriting.");
      const offer = autoPrice(line.lot, line, rateNumber);
      items.push([idText(line.lot.id), String(qty), line.weight.trim(), line.tariff.trim(), offer ? offer.toFixed(2) : price, price]);
    }
    setLocalError(null);
    onSubmit([name.trim(), date, JSON.stringify(items), rate.trim()]);
  };

  const free = stock.filter((item) => !lines.some((line) => line.lot.id === item.id));

  return (
    <FormSheet open={open} title="Yangi mijoz / sotuv" submitLabel="Sotuvni tasdiqlash" busy={busy} onClose={onClose} onSubmit={submit}>
      <label className="field">
        <span className="field-label">Mijoz nomi</span>
        <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Sotuv sanasi</span>
        <input className="input" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Hisoblash kursi (KRW / USD)</span>
        <input className="input" type="number" inputMode="decimal" value={rate} onChange={(event) => setRate(event.target.value)} />
      </label>

      {stock.length === 0 ? <p className="sheet-hint">Yangi sotuv uchun omborda mahsulot bo‘lishi kerak.</p> : (
        <div className="sales-pick">
          <label className="field">
            <span className="field-label">Ombordagi mahsulot</span>
            <select className="input" value={picked} onChange={(event) => setPicked(event.target.value)}>
              <option value="">Tanlang…</option>
              {free.map((item) => (
                <option key={idText(item.id)} value={idText(item.id)}>
                  {str(item.model)} · {str(item.company_name)} · {num(item.available)} dona{specs(item) ? " · " + specs(item) : ""}
                </option>
              ))}
            </select>
          </label>
          <Button variant="tinted" onClick={addLine}>+ Mahsulot tanlash</Button>
        </div>
      )}

      {lines.map((line, index) => {
        const auto = autoPrice(line.lot, line, rateNumber);
        return (
          <div key={idText(line.lot.id)} className="sales-line card">
            <strong>{str(line.lot.model)} · {str(line.lot.company_name)}</strong>
            <span className="row-sub">
              {specs(line.lot)}{specs(line.lot) ? " · " : ""}Qoldiq: {num(line.lot.available)} · Tannarx: {num(line.lot.qty) ? won(num(line.lot.cost) / num(line.lot.qty)) : "—"}
            </span>
            <label className="field">
              <span className="field-label">Soni</span>
              <input className="input" type="number" inputMode="numeric" value={line.qty} onChange={(event) => update(index, { qty: event.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Bir dona vazni (kg)</span>
              <input className="input" type="number" inputMode="decimal" value={line.weight} onChange={(event) => update(index, { weight: event.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Cargo $/kg</span>
              <input className="input" type="number" inputMode="decimal" value={line.tariff} onChange={(event) => update(index, { tariff: event.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Kelishilgan narx $ / dona</span>
              <input
                className="input"
                type="number"
                inputMode="decimal"
                value={priceOf(line)}
                placeholder={auto ? auto.toFixed(2) : ""}
                onChange={(event) => update(index, { price: event.target.value, manual: true })}
              />
            </label>
            <span className="row-sub">
              {auto > 0
                ? "Cargo bilan tannarx: $" + auto.toFixed(2) + " · Farq: $" + ((Number(priceOf(line)) || 0) - auto).toFixed(2)
                : "Kurs, vazn va tarifni kiriting."}
            </span>
            <div className="goods-actions">
              {line.manual ? <Button variant="plain" size="s" onClick={() => update(index, { manual: false, price: "" })}>Avtomatik narxni tiklash</Button> : null}
              <Button variant="plain" size="s" onClick={() => setLines((current) => current.filter((_, i) => i !== index))}>Olib tashlash</Button>
            </div>
          </div>
        );
      })}

      {lines.length ? <strong>Yangi yuk: {usd(total)}</strong> : null}
      <p className="sheet-hint">Saqlanganda mahsulotlar ombordan ayiriladi.</p>
      {localError || error ? <p className="field-error" role="alert">{localError ?? error}</p> : null}
    </FormSheet>
  );
}
