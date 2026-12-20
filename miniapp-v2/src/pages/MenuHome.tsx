import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ROLE_LABEL } from "../access";
import { canSeeReport } from "./MorePage";
import { api } from "../api";
import { Glyph, type GlyphName } from "../components/Glyph";
import { PageHead } from "../components/PageHead";
import { isRec, recs } from "../components/SheetForm";
import { useSession } from "../session";

type Entry = { key: string; title: string; sub: string; icon: GlyphName; tone?: string; to: string; show: boolean };

/** Prototype "Menyu": navy profile card plus grouped navigation rows, filtered by access.ts permissions. */
export function MenuHome() {
  const session = useSession();
  const navigate = useNavigate();
  const owner = session.role === "admin" || session.role === "business";
  const admin = session.role === "admin";
  const rights = session.rights;
  const [companyCount, setCompanyCount] = useState<number | null>(null);

  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    api<unknown>("view", { view: "home" })
      .then((data) => {
        if (!cancelled && isRec(data)) setCompanyCount(recs(data.companies).length);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [owner]);

  const groups: { title: string; items: Entry[] }[] = [
    {
      title: "Savdo va hisob",
      items: [
        { key: "companies", title: "Kompaniyalar", sub: "Kompaniya bo‘yicha xaridlar", icon: "Building2", to: "/moliya/companies", show: owner },
        { key: "banks", title: "Karta va limit", sub: "Kredit qarzi, to‘lov va bo‘sh limit", icon: "CreditCard", to: "/moliya/banks", show: owner || rights.some((r) => r.startsWith("bank")) },
        { key: "sales", title: "Sotuvlar", sub: "Eksport va do‘kon tushumi", icon: "ChartPie", to: "/savdo", show: owner || rights.includes("sales_read") || rights.includes("sales_manage") || session.role === "manager" || rights.includes("shop_read") || rights.includes("shop_manage") },
        { key: "export", title: "Eksport hisobi", sub: "Partiyalar, to‘lovlar va foyda", icon: "PlaneTakeoff", to: "/savdo/export", show: owner || rights.includes("sales_read") },
        { key: "customers", title: "Mijozlar", sub: "Qarz, to‘lov va sotuv tarixi", icon: "UserRound", to: "/savdo/customers", show: owner || rights.includes("sales_read") || rights.includes("sales_manage") },
        { key: "store", title: "Do‘kon", sub: "Xarajatlar va foyda", icon: "Store", tone: "sea", to: "/savdo/shop", show: owner || session.role === "manager" || rights.includes("shop_read") || rights.includes("shop_manage") },
        { key: "returns", title: "Qaytarish", sub: "Sotuvni omborga qaytarish", icon: "RotateCcw", to: "/savdo/returns", show: owner || rights.includes("sales_read") },
      ],
    },
    {
      title: "Xarid va ombor",
      items: [
        { key: "orders", title: "Xaridlar", sub: "Barcha buyurtmalar", icon: "ShoppingBag", to: "/tovarlar/orders", show: owner || rights.includes("orders") || rights.includes("prices") },
        { key: "stock", title: "Ombor", sub: "Ombordagi qoldiq", icon: "Warehouse", to: "/tovarlar/stock", show: owner || rights.includes("stock") },
        { key: "pending", title: "Omborga qabul", sub: "Olinmagan yuklar", icon: "PackageCheck", tone: "cream", to: "/tovarlar/pending", show: owner || rights.includes("pickup") || rights.includes("pick") },
        { key: "addresses", title: "Ombor manzillari", sub: "Saqlangan yetkazish manzillari", icon: "Truck", to: "/koproq/manzillar", show: owner || rights.includes("pickup") || rights.includes("stock") || rights.includes("pick") },
        { key: "history", title: "Qabul tarixi", sub: "Olingan yuklar tarixi", icon: "Clock3", to: "/tovarlar/history", show: owner || (rights.includes("pickup") && rights.includes("business_all")) },
      ],
    },
    {
      title: "Hisobotlar",
      items: [
        { key: "report", title: "Moliyaviy hisobot", sub: "Davr natijalari", icon: "FileChartColumn", to: "/koproq/hisobot", show: canSeeReport(session) },
        { key: "expenses", title: "Xarajatlar", sub: "Xarajatlar va xodimlar hisobi", icon: "ReceiptText", tone: "cream", to: "/moliya/expenses", show: owner || rights.some((r) => r.startsWith("expense")) },
        { key: "profit", title: "Foyda / zarar", sub: "Davr bo‘yicha natija", icon: "CircleDollarSign", tone: "sea", to: "/moliya/profit", show: owner || rights.includes("profit_read") },
        { key: "analytics", title: "Analitika", sub: "Model qidiruvi va narxlar", icon: "ChartPie", tone: "lilac", to: "/koproq/analytics", show: owner || session.role === "analytics" || rights.includes("analytics") },
      ],
    },
    {
      title: "Boshqaruv",
      items: [
        { key: "staff", title: "Xodimlar va ruxsatlar", sub: "Operatsiya, analitika va do‘kon menejeri", icon: "ShieldCheck", to: "/koproq/staff", show: admin },
        { key: "excel", title: "Excel", sub: "Excel havolasi", icon: "FileText", to: "/koproq/excel", show: admin },
        { key: "search", title: "Qidiruv", sub: "Buyurtma, model, mijoz, karta", icon: "ScanText", to: "/qidiruv", show: session.role !== "manager" },
        { key: "profile", title: "Profil", sub: ROLE_LABEL[session.role], icon: "Settings2", to: "/koproq/profile", show: true },
      ],
    },
  ];

  const scope = owner
    ? (companyCount != null ? companyCount + " ta kompaniya  ·  " : "") + "Rahbar ko‘rinishi"
    : (session.companies ?? []).map((c) => c.name).join(", ") || ROLE_LABEL[session.role];

  return (
    <>
      <PageHead title="Menyu" />
      <div className="profile-card">
        <div className="profile-top">
          <span className="profile-brand">DODA TECH</span>
          <span className="profile-role">{ROLE_LABEL[session.role]}</span>
        </div>
        <span className="profile-sub">{session.name ? session.name + "  ·  " : ""}{scope}</span>
      </div>
      {groups.map((group) => {
        const items = group.items.filter((item) => item.show);
        if (items.length === 0) return null;
        return (
          <section className="block" key={group.title}>
            <div className="block-head"><h2 className="block-title small">{group.title}</h2></div>
            <div className="menu-list">
              {items.map((item) => (
                <button type="button" className="menu-row" key={item.key} onClick={() => navigate(item.to)}>
                  <span className={"menu-ico tone-" + (item.tone ?? "blue")}><Glyph name={item.icon} size={22} /></span>
                  <span className="row-text">
                    <span className="row-name">{item.title}</span>
                    <span className="row-meta">{item.sub}</span>
                  </span>
                  <Glyph name="ChevronRight" size={18} className="row-arrow" />
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}
