import { useNavigate } from "react-router-dom";

import { Glyph, type GlyphName } from "../components/Glyph";
import { HeroArt } from "../components/HeroArt";
import { PageHead } from "../components/PageHead";
import { useSession } from "../session";

/** Prototype "Yangi amal": quick-action hub that jumps to the real forms. */
export function PlusPage() {
  const session = useSession();
  const navigate = useNavigate();
  const owner = session.role === "admin" || session.role === "business";
  const rights = session.rights;
  const actions: { key: string; title: string; sub: string; icon: GlyphName; to: string; show: boolean }[] = [
    { key: "buy", title: "Yangi xarid", sub: "Chekdan ma’lumot olish", icon: "ScanText", to: "/chek", show: owner },
    { key: "pick", title: "Omborga qabul", sub: "Yetib kelgan yukni olindi qilish", icon: "PackageCheck", to: "/tovarlar/pending", show: owner || rights.includes("pickup") || rights.includes("pick") },
    { key: "sale", title: "Yangi sotuv", sub: "Mijozga eksport sotuvi", icon: "PlaneTakeoff", to: "/savdo/customers?open=sale", show: owner || rights.includes("sales_manage") },
    { key: "pay", title: "Mijoz to‘lovi", sub: "Mijozdan to‘lov qabul qilish", icon: "CircleDollarSign", to: "/savdo/customers?open=pay", show: owner || rights.includes("sales_manage") },
    { key: "shop", title: "Do‘kon", sub: "Do‘kon sotuvi va xarajatlari", icon: "Store", to: "/savdo/shop", show: owner || session.role === "manager" || rights.includes("shop_manage") },
    { key: "expense", title: "Xarajat kiritish", sub: "Xarajat summasi va izohi", icon: "ReceiptText", to: "/moliya/expenses?open=expense", show: owner || rights.includes("expense_add") },
    { key: "card", title: "Kartaga to‘lov", sub: "Karta to‘lovi yoki to‘ldirish", icon: "Banknote", to: "/moliya/banks?open=pay", show: owner || rights.includes("bank_pay") },
  ];
  const visible = actions.filter((item) => item.show);
  return (
    <>
      <PageHead title="Yangi amal" back="/" />
      <div className="hero-card plus-hero">
        <div className="hero-card-top">
          <div className="hero-card-main">
            <span className="hero-over">DODA TECH</span>
            <strong className="hero-sect">Nima qo‘shamiz?</strong>
          </div>
          <HeroArt />
        </div>
      </div>
      {visible.length === 0 ? <p className="note">Sizga ochiq tezkor amallar yo‘q.</p> : null}
      <div className="menu-list">
        {visible.map((item) => (
          <button type="button" className="menu-row" key={item.key} onClick={() => navigate(item.to)}>
            <span className="menu-ico tone-blue"><Glyph name={item.icon} size={22} /></span>
            <span className="row-text">
              <span className="row-name">{item.title}</span>
              <span className="row-meta">{item.sub}</span>
            </span>
            <Glyph name="ChevronRight" size={18} className="row-arrow" />
          </button>
        ))}
      </div>
      <div className="info-card">
        <Glyph name="Info" size={20} />
        <div className="row-text">
          <span className="row-name muted-strong">Chek orqali xarid</span>
          <span className="row-meta">Xarid cheklari Telegram bot chatiga yuboriladi — buyurtma avtomatik qo‘shiladi.</span>
        </div>
      </div>
    </>
  );
}
