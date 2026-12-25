import { idText, num, recs, str, today, type Rec } from "../components/SheetForm";
import { useRunner } from "./ExportView";
import { Button } from "../components/ui";
import { formatDate, usd, won } from "../format";

function specs(row: Rec): string {
  return ["cpu", "gpu", "ram", "ssd", "display"].map((key) => str(row[key])).filter(Boolean).join(" · ");
}

export function ShopView({ data, role, rights }: { data: unknown; role: string; rights: string[] }) {
  const shop: Rec = data && typeof data === "object" ? (data as Rec) : {};
  const stock = recs(shop.stock);
  const sales = recs(shop.sales);
  const expenses = recs(shop.expenses);
  const debts = recs(shop.company_debts);
  const credit = recs(shop.credit_customers);
  const available = recs(shop.available);
  const owner = role === "admin" || role === "business";
  // Same rule as renderShop(): admin/business, or an operations worker with shop_manage.
  const admin = owner || shop.can_manage === true || rights.includes("shop_manage");
  const canSell = admin || role === "manager";
  const runner = useRunner(() => window.location.reload());
  const open = runner.open;

  const creditSaleIds = new Set(credit.flatMap((customer) => recs(customer.sales).map((sale) => idText(sale.id))));
  const stockLeft = stock.reduce((sum, item) => sum + num(item.available), 0);
  const creditDebt = credit.reduce((sum, customer) => sum + num(customer.balance), 0);

  const transfer = () => open({
    cmd: "shop_transfer",
    title: "Tannarxda do‘konga berish",
    fields: [
      { name: "lot", label: "Mahsulot", type: "select", options: available.map((item) => ({ value: idText(item.id), label: str(item.model) + " · " + str(item.company_name) + " · " + num(item.available) + " dona" })) },
      { name: "qty", label: "Soni", type: "number", value: 1 },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    // [lot, qty, date]
    build: (v) => [v.lot, v.qty, v.date],
  });

  const expense = () => open({
    cmd: "shop_expense",
    title: "Do‘kon xarajati",
    fields: [
      { name: "amount", label: "KRW summa", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
      { name: "note", label: "Izoh" },
    ],
    // [amount KRW, date, note]
    build: (v) => [v.amount, v.date, v.note],
  });

  const sell = (item: Rec) => open({
    cmd: "shop_sell",
    title: "Naqd sotuv · " + str(item.model),
    fields: [
      { name: "qty", label: "Soni (qoldiq " + num(item.available) + ")", type: "number", value: 1 },
      { name: "price", label: "Dona USD", type: "number" },
      admin
        ? { name: "rate", label: "Haqiqiy KRW/USD kursi (0 = keyin)", type: "number", value: 0 }
        : { name: "rate", label: "Kurs", type: "select", options: [{ value: "0", label: "Keyin administrator kiritadi" }] },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    // [shop stock, qty, price USD, rate, date]
    build: (v) => [idText(item.id), v.qty, v.price, v.rate, v.date],
  });

  const creditSell = (item: Rec) => open({
    cmd: "shop_credit_sell",
    title: "Qarzga sotuv · " + str(item.model),
    fields: [
      { name: "qty", label: "Soni (qoldiq " + num(item.available) + ")", type: "number", value: 1 },
      { name: "price", label: "Dona USD", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
      { name: "name", label: "Mijoz ismi" },
    ],
    // [shop stock, qty, price USD, date, customer name]
    build: (v) => [idText(item.id), v.qty, v.price, v.date, v.name],
  });

  const exchange = (sale: Rec) => open({
    cmd: "shop_exchange",
    title: "Haqiqiy KRW tushumi · " + str(sale.model),
    fields: [
      { name: "won", label: "KRW", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    // [sale, KRW, date]
    build: (v) => [idText(sale.id), v.won, v.date],
  });

  const creditPay = (sale: Rec) => open({
    cmd: "shop_credit_pay",
    title: "Do‘kon qarzini to‘lash · " + str(sale.model),
    fields: [
      { name: "amount", label: "USD summa", type: "number", value: (num(sale.balance) / 100).toFixed(2) },
      { name: "won", label: "Haqiqiy KRW tushum", type: "number" },
      { name: "date", label: "Sana", type: "date", value: today() },
    ],
    // [sale, USD amount, KRW, date]
    build: (v) => [idText(sale.id), v.amount, v.won, v.date],
  });

  const companyPay = (company: Rec) => open({
    cmd: "shop_company_pay",
    title: "Do‘kon tannarx to‘lovi · " + str(company.name),
    fields: [
      { name: "amount", label: "Summa KRW", type: "number", value: num(company.balance) },
      { name: "date", label: "Sana", type: "date", value: today() },
      { name: "note", label: "Izoh" },
    ],
    // [company, amount KRW, date, note]
    build: (v) => [idText(company.id), v.amount, v.date, v.note],
  });

  return (
    <>
      <div className="card sales-card">
        <strong>Do‘konning alohida hisobi</strong>
        {admin ? (
          <>
            <span>Foyda / zarar: <strong>{shop.profit == null ? "Kurs kiritilishi kerak" : won(num(shop.profit))}</strong></span>
            <span className="row-sub">Koreya eksport foydasiga qo‘shilmaydi.</span>
          </>
        ) : <span className="row-sub">Mahsulot va sotuvlar</span>}
        <span className="row-sub">Do‘kon ombori: {stockLeft} dona</span>
        {admin ? (
          <div className="goods-actions">
            {available.length ? <Button onClick={transfer}>+ Ombordan do‘konga berish</Button> : null}
            <Button variant="tinted" onClick={expense}>+ Do‘kon xarajati</Button>
          </div>
        ) : null}
      </div>

      <details className="card sales-card" open>
        <summary>Do‘kon ombori · {stockLeft} dona</summary>
        {stock.filter((item) => num(item.available) > 0).length === 0 ? <span className="row-sub">Do‘konda mahsulot yo‘q.</span> : null}
        {stock.filter((item) => num(item.available) > 0).map((item, index) => (
          <div key={idText(item.id) || index} className="sales-line">
            <strong>{str(item.model)}</strong>
            <span className="row-sub">{formatDate(item.dt)} · {num(item.available)} / {num(item.qty)} dona</span>
            {admin && item.cost != null ? <span className="row-sub">Tannarx jami {won(num(item.cost))}</span> : null}
            {admin && num(item.cargo_krw) > 0 ? (
              <span className="row-sub">
                Kargo {won(num(item.cargo_krw))} · Jami {won(num(item.cost) + num(item.cargo_krw))}
                {str(item.fx_rate) ? " · Kurs " + str(item.fx_rate) : ""}
              </span>
            ) : null}
            {specs(item) ? <span className="row-sub">{specs(item)}</span> : null}
            {canSell ? (
              <div className="goods-actions">
                <Button variant="tinted" size="s" onClick={() => sell(item)}>Naqd sotuv</Button>
                <Button size="s" onClick={() => creditSell(item)}>Qarzga sotuv</Button>
              </div>
            ) : null}
          </div>
        ))}
      </details>

      {admin && available.length ? (
        <details className="card sales-card">
          <summary>Omborda do‘konga berish uchun · {available.length}</summary>
          {available.map((item, index) => (
            <div key={idText(item.id) || index} className="sales-line">
              <span>{str(item.model)} · {str(item.company_name)}</span>
              <span className="row-sub">{num(item.available)} dona{specs(item) ? " · " + specs(item) : ""}</span>
            </div>
          ))}
        </details>
      ) : null}

      <details className="card sales-card">
        <summary>Do‘kon mijozlari · {usd(creditDebt)} qarz</summary>
        {credit.length === 0 ? <span className="row-sub">Qarzga sotuvlar yo‘q.</span> : null}
        {credit.map((customer, index) => (
          <details key={idText(customer.id) || index} className="sales-line">
            <summary>{str(customer.name)} · {usd(num(customer.balance))}</summary>
            <span className="row-sub">Jami {usd(num(customer.total))} · To‘langan {usd(num(customer.paid))}</span>
            {recs(customer.sales).map((sale, saleIndex) => (
              <div key={idText(sale.id) || saleIndex} className="sales-line">
                <strong>{str(sale.model)} · {num(sale.qty)} dona</strong>
                <span className="row-sub">{formatDate(sale.dt)} · Qoldiq {usd(num(sale.balance))}</span>
                {recs(sale.payments).map((payment, paymentIndex) => (
                  <span key={idText(payment.id) || paymentIndex} className="row-sub">
                    {formatDate(payment.dt)} · −{usd(num(payment.amount))}{admin && payment.won != null ? " · " + won(num(payment.won)) : ""}
                  </span>
                ))}
                {admin && num(sale.balance) > 0 ? <Button size="s" onClick={() => creditPay(sale)}>To‘lov kiritish</Button> : null}
              </div>
            ))}
          </details>
        ))}
      </details>

      <details className="card sales-card">
        <summary>Do‘kon sotuvlari ({sales.length})</summary>
        {sales.length === 0 ? <span className="row-sub">Hozircha sotuvlar yo‘q.</span> : null}
        {sales.map((sale, index) => (
          <div key={idText(sale.id) || index} className="sales-line">
            <span>{formatDate(sale.dt)} · {str(sale.model)} · {num(sale.qty)} × {usd(num(sale.price))}</span>
            {admin ? (
              <span className="row-sub">
                {sale.won == null ? "Kurs kiritilmagan" : won(num(sale.won)) + (sale.profit != null ? " · Natija " + won(num(sale.profit)) : "")}
              </span>
            ) : null}
            {admin && sale.won == null && !creditSaleIds.has(idText(sale.id)) ? (
              <Button variant="tinted" size="s" onClick={() => exchange(sale)}>Haqiqiy KRW tushumi</Button>
            ) : null}
          </div>
        ))}
      </details>

      {admin ? (
        <>
          <details className="card sales-card">
            <summary>Kompaniyalar bilan tannarx hisob-kitobi</summary>
            <span className="row-sub">Do‘kon olgan tannarx qarzi. To‘lov faqat qayd qilinadi, eksport foydasiga yoki bank limitiga ta’sir qilmaydi.</span>
            {debts.length === 0 ? <span className="row-sub">Qarz yo‘q.</span> : null}
            {debts.map((company, index) => (
              <div key={idText(company.id) || index} className="sales-line">
                <strong>{str(company.name)}</strong>
                <span className="row-sub">Berilgan: {won(num(company.owed))} · To‘langan: {won(num(company.paid))}</span>
                <span>Qoldiq: <strong>{won(num(company.balance))}</strong></span>
                {num(company.balance) > 0 ? <Button variant="tinted" size="s" onClick={() => companyPay(company)}>To‘lovni qayd qilish</Button> : null}
                {recs(company.payments).map((payment, paymentIndex) => (
                  <span key={idText(payment.id) || paymentIndex} className="row-sub">{formatDate(payment.dt)} · {won(num(payment.amount))}{str(payment.note) ? " · " + str(payment.note) : ""}</span>
                ))}
              </div>
            ))}
          </details>

          <details className="card sales-card">
            <summary>Do‘kon xarajatlari ({expenses.length})</summary>
            {expenses.length === 0 ? <span className="row-sub">Xarajatlar yo‘q.</span> : null}
            {expenses.map((item, index) => (
              <span key={idText(item.id) || index} className="row-sub">{formatDate(item.dt)} · {str(item.note)} · {won(num(item.amount))}</span>
            ))}
          </details>
        </>
      ) : null}
      {runner.sheet}
    </>
  );
}
