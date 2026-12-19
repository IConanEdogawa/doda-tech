import { useLocation, useNavigate } from "react-router-dom";

import { featuresFor } from "../catalog";
import { useSession } from "../session";
import { Glyph, type GlyphName } from "./Glyph";

const STOCK_SECTIONS = ["stock", "pending", "history"];

/** Prototype bottom menu: Asosiy · Xarid · [+] · Ombor · Menyu, filtered by the user's access. */
export function TabBar() {
  const session = useSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const owner = session.role === "admin" || session.role === "business";
  const rights = session.rights;

  const goods = featuresFor("goods", session).map((feature) => feature.id);
  const canOrders = goods.includes("orders");
  const canStock = goods.includes("stock");
  let goodsSection: string | null = pathname.startsWith("/tovarlar/") ? pathname.split("/")[2] : pathname === "/tovarlar" ? "" : null;
  if (goodsSection === "") {
    // /tovarlar redirects to the remembered section; mirror that choice while it resolves.
    let stored: string | null = null;
    try { stored = window.localStorage.getItem("doda-goods-tab"); } catch { stored = null; }
    goodsSection = stored && goods.includes(stored) ? stored : null;
    if (goodsSection === null) goodsSection = canStock ? "stock" : canOrders ? "orders" : "";
  }
  const inStock = goodsSection !== null && (STOCK_SECTIONS.includes(goodsSection) || (goodsSection === "" && !canOrders));
  const inPurchase =
    goodsSection !== null && !inStock && goodsSection !== "lot"
      ? true
      : pathname.startsWith("/tovarlar/lot/") || pathname === "/chek";

  const hasPlus =
    owner ||
    rights.includes("pickup") ||
    rights.includes("pick") ||
    rights.includes("sales_manage") ||
    rights.includes("expense_add") ||
    rights.includes("bank_pay") ||
    session.role === "manager" ||
    rights.includes("shop_manage");

  type Item = { key: string; label: string; icon: GlyphName; to: string; active: boolean; show: boolean; plus?: boolean };
  const items: Item[] = [
    { key: "home", label: "Asosiy", icon: "House", to: "/", active: pathname === "/" || pathname.startsWith("/bosh/"), show: featuresFor("home", session).length > 0 },
    { key: "orders", label: "Xarid", icon: "ShoppingBag", to: "/tovarlar/orders", active: inPurchase, show: canOrders },
    { key: "plus", label: "Yangi amal", icon: "Plus", to: "/yangi", active: pathname === "/yangi", show: hasPlus, plus: true },
    { key: "stock", label: "Ombor", icon: "Warehouse", to: canStock ? "/tovarlar/stock" : "/tovarlar/pending", active: inStock, show: canStock || goods.includes("pending") },
    { key: "menu", label: "Menyu", icon: "LayoutGrid", to: "/koproq", active: pathname === "/koproq", show: true },
  ];
  const visible = items.filter((item) => item.show);
  if (visible.length === 0) return null;

  return (
    <nav className="tabbar" aria-label="Asosiy menyu">
      <div className="tabbar-row">
        {visible.map((item) =>
          item.plus ? (
            <button
              key={item.key}
              type="button"
              className={item.active ? "tab tab-plus is-active" : "tab tab-plus"}
              aria-label={item.label}
              onClick={() => navigate(item.to)}
            >
              <span className="tab-plus-box">
                <Glyph name="Plus" size={28} />
              </span>
            </button>
          ) : (
            <button
              key={item.key}
              type="button"
              className={item.active ? "tab is-active" : "tab"}
              aria-current={item.active ? "page" : undefined}
              onClick={() => navigate(item.to, { replace: true })}
            >
              <Glyph name={item.icon} size={24} />
              <span className="tab-label">{item.label}</span>
            </button>
          ),
        )}
      </div>
    </nav>
  );
}
