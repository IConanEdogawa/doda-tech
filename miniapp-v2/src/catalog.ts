import { canSee, type Audience, type Session } from "./access";

export const TABS = [
  { id: "home", path: "/", label: "Bosh sahifa" },
  { id: "goods", path: "/tovarlar", label: "Tovarlar" },
  { id: "sales", path: "/savdo", label: "Savdo" },
  { id: "finance", path: "/moliya", label: "Moliya" },
  { id: "more", path: "/koproq", label: "Ko‘proq" },
] as const;

export type TabId = (typeof TABS)[number]["id"];

export type Feature = {
  id: string;
  tab: TabId;
  title: string;
  summary: string;
  legacy: string;
  audience: Audience;
};

const right = (...any: string[]): Audience => ({ kind: "right", any });

export const FEATURES: Feature[] = [
  {
    id: "search",
    tab: "home",
    title: "Qidiruv",
    summary: "Buyurtma raqami, model, mijoz, karta (oxirgi 4 raqam) va xodim bo‘yicha.",
    legacy: "alohida qidiruvlar: orders, customers, analytics",
    audience: { kind: "operations" },
  },
  {
    id: "stock",
    tab: "home",
    title: "Ombor",
    summary: "Ombordagi qoldiq kartochkasi.",
    legacy: "home stat-tile, stock",
    audience: right("stock"),
  },
  {
    id: "pending",
    tab: "home",
    title: "Olinmagan",
    summary: "Olinmagan yuklar kartochkasi.",
    legacy: "home stat-tile, pickup",
    audience: right("pickup", "pick"),
  },
  {
    id: "customer-debt",
    tab: "home",
    title: "Mijozlar qarzi",
    summary: "Mijozlar qarzi jamlanmasi.",
    legacy: "customers",
    audience: right("sales_read"),
  },
  {
    id: "card-limit",
    tab: "home",
    title: "Kartalar bo‘sh limiti",
    summary: "Kartalardagi bo‘sh limit jamlanmasi.",
    legacy: "banks",
    audience: right("banks"),
  },
  {
    id: "purchases",
    tab: "home",
    title: "Davr xaridlari",
    summary: "Tanlangan davrdagi xaridlar.",
    legacy: "home, renderPurchasePeriod",
    audience: { kind: "staff" },
  },
  {
    id: "expense",
    tab: "home",
    title: "Yangi xarajat",
    summary: "Tezkor xarajat.",
    legacy: "expense, staff_expense",
    audience: right("expense_add"),
  },
  {
    id: "pick",
    tab: "home",
    title: "Yukni olindi qilish",
    summary: "Tezkor qabul.",
    legacy: "pick",
    audience: right("pick"),
  },
  {
    id: "sale",
    tab: "home",
    title: "Yangi sotuv",
    summary: "Tezkor sotuv.",
    legacy: "customer_v2_create, shop_sell",
    audience: right("sales_manage"),
  },
  {
    id: "customer-pay",
    tab: "home",
    title: "Mijoz to‘lovi",
    summary: "Tezkor mijoz to‘lovi.",
    legacy: "customer_v2_pay",
    audience: right("sales_manage"),
  },
  {
    id: "card-pay",
    tab: "home",
    title: "Karta to‘lovi / to‘ldirish",
    summary: "Tezkor karta to‘lovi yoki depozit.",
    legacy: "pay, deposit",
    audience: right("bank_pay"),
  },
  {
    id: "company-filter",
    tab: "home",
    title: "Kompaniya filtri",
    summary: "Barcha bo‘limlarda saqlanadigan kompaniya chipi.",
    legacy: "company_center tanlovi",
    audience: { kind: "operations" },
  },
  {
    id: "new-purchase",
    tab: "home",
    title: "Yangi xarid",
    summary: "Botga chuqur havola. Ilova yopilmaydi.",
    legacy: "Yangi xarid (tg.close)",
    audience: { kind: "staff" },
  },
  {
    id: "pending",
    tab: "goods",
    title: "Olinmagan",
    summary: "Olinmagan yuklar, olindi va qabulni bekor qilish.",
    legacy: "pickup, pick, undo_pick",
    audience: right("pickup", "pick"),
  },
  {
    id: "stock",
    tab: "goods",
    title: "Ombor",
    summary: "Modellar bo‘yicha ombor.",
    legacy: "stock",
    audience: right("stock"),
  },
  {
    id: "orders",
    tab: "goods",
    title: "Xaridlar",
    summary: "Barcha buyurtmalar va kompaniya filtri.",
    legacy: "orders",
    audience: right("orders", "prices"),
  },
  {
    id: "order",
    tab: "goods",
    title: "Buyurtma kartochkasi",
    summary: "Parametr, narx va son, bekor qilish, refund.",
    legacy: "edit_product, finance_edit_order, finance_cancel_order, finance_refund_order, order_finance",
    audience: right("orders", "product_edit", "order_finance"),
  },
  {
    id: "history",
    tab: "goods",
    title: "Tarix",
    summary: "Olingan yuklar tarixi.",
    legacy: "pickup_history",
    audience: right("pickup"),
  },
  {
    id: "customers",
    tab: "sales",
    title: "Mijozlar",
    summary: "Qarz, to‘lov, yangi yuk, chek va tarix.",
    legacy: "customers, customer_v2_create, customer_v2_pay, sales_edit_payment, customer_check",
    audience: right("sales_read"),
  },
  {
    id: "export",
    tab: "sales",
    title: "Eksport sotuvlari",
    summary: "Partiya, qator, almashtirish va kargo.",
    legacy: "sales, sales_edit_line, export_exchange, export_costs",
    audience: right("sales_read"),
  },
  {
    id: "returns",
    tab: "sales",
    title: "Qaytarish",
    summary: "Sotuvni qaytarish.",
    legacy: "sale_returns, sale_return_safe",
    audience: right("sales_manage"),
  },
  {
    id: "shop",
    tab: "sales",
    title: "Do‘kon",
    summary: "Sotuv, nasiya, xarajat, kompaniya qarzi va KRW tushum.",
    legacy: "shop, shop_transfer, shop_expense, shop_sell, shop_credit_sell, shop_exchange, shop_company_pay, shop_credit_pay",
    audience: { kind: "shop" },
  },
  {
    id: "banks",
    tab: "finance",
    title: "Banklar va kartalar",
    summary: "Barcha banklar, to‘lov, to‘ldirish va tahrir.",
    legacy: "banks, bank, card, edit_bank, edit_card, pay, deposit",
    audience: right("banks", "bank_edit", "bank_pay"),
  },
  {
    id: "expenses",
    tab: "finance",
    title: "Xarajatlar",
    summary: "Xarajat, tahrir, xodimga qaytarish va birlashtirish.",
    legacy: "expenses, expense, staff_expense, edit_expense, reimburse, merge_employee",
    audience: right("expenses", "expense_add", "expense_edit", "expense_reimburse"),
  },
  {
    id: "companies",
    tab: "finance",
    title: "Kompaniyalar",
    summary: "Kompaniya tanlovi va hisob-kitob.",
    legacy: "company_center",
    audience: { kind: "staff" },
  },
  {
    id: "new-company",
    tab: "finance",
    title: "Yangi kompaniya",
    summary: "Kompaniya qo‘shish. Faqat administrator.",
    legacy: "company",
    audience: { kind: "owner" },
  },
  {
    id: "company-pay",
    tab: "finance",
    title: "Kompaniya to‘lovi",
    summary: "Kompaniya bilan hisob-kitob to‘lovi.",
    legacy: "companypay",
    audience: { kind: "staff" },
  },
  {
    id: "profit",
    tab: "finance",
    title: "Foyda / zarar",
    summary: "Davr bo‘yicha foyda va zarar.",
    legacy: "profit",
    audience: right("profit_read"),
  },
  {
    id: "analytics",
    tab: "more",
    title: "Analitika",
    summary: "Model qidiruvi, grafik va Excel narxlari.",
    legacy: "analytics",
    audience: { kind: "analytics" },
  },
  {
    id: "staff",
    tab: "more",
    title: "Xodimlar va ruxsatlar",
    summary: "Operatsiya, analitika va do‘kon menejeri ruxsatlari.",
    legacy: "operations_staff, analytics_staff, shop_manager",
    audience: { kind: "owner" },
  },
  {
    id: "excel",
    tab: "more",
    title: "Excel",
    summary: "Excel havolasi. Faqat administrator.",
    legacy: "excel, set_excel_url",
    audience: { kind: "owner" },
  },
  {
    id: "profile",
    tab: "more",
    title: "Profil",
    summary: "Telegram ID.",
    legacy: "denied ekranidagi Telegram ID",
    audience: { kind: "operations" },
  },
];

export function featuresFor(tab: TabId, session: Session): Feature[] {
  return FEATURES.filter((feature) => feature.tab === tab && canSee(session, feature.audience));
}

export function visibleTabs(session: Session): (typeof TABS)[number][] {
  return TABS.filter((tab) => featuresFor(tab.id, session).length > 0);
}

export function findFeature(tab: TabId, id: string): Feature | undefined {
  return FEATURES.find((feature) => feature.tab === tab && feature.id === id);
}

export function tabById(id: TabId): (typeof TABS)[number] {
  const tab = TABS.find((item) => item.id === id);
  if (!tab) throw new Error(id);
  return tab;
}

export function featurePath(feature: Feature): string {
  const prefix = feature.tab === "home" ? "/bosh" : tabById(feature.tab).path;
  return `${prefix}/${feature.id}`;
}

const TAB_ROOTS = ["/", "/yangi", "/koproq", "/tovarlar", "/tovarlar/orders", "/tovarlar/stock"];

/** Screens reachable straight from the bottom menu: no Telegram BackButton there. */
export function isTabRoot(pathname: string): boolean {
  return TAB_ROOTS.includes(pathname);
}
