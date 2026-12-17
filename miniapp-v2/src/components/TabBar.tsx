import { useLocation, useNavigate } from "react-router-dom";

import { visibleTabs, type TabId } from "../catalog";
import { useSession } from "../session";

export function TabBar() {
  const session = useSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const tabs = visibleTabs(session);
  if (tabs.length === 0) return null;

  return (
    <nav className="tabbar" aria-label="Asosiy menyu">
      {tabs.map((tab) => {
        const selected =
          tab.path === "/"
            ? pathname === "/" || pathname.startsWith("/bosh/")
            : pathname === tab.path || pathname.startsWith(`${tab.path}/`);
        return (
          <button
            key={tab.id}
            type="button"
            className={selected ? "tab is-active" : "tab"}
            aria-current={selected ? "page" : undefined}
            onClick={() => navigate(tab.path, { replace: true })}
          >
            <span className="tab-ico">
              <TabIcon id={tab.id} />
            </span>
            <span className="tab-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

function TabIcon({ id }: { id: TabId }) {
  const path = {
    home: "M4 11 12 4l8 7v9H4z",
    goods: "M4 7h16v12H4zM8 7V5h8v2",
    sales: "M5 8h14l-1.2 11H6.2zM8 8l1-3h6l1 3",
    finance: "M4 9h16v9H4zM4 9l8-4 8 4",
    more: "M6 12h.1M12 12h.1M18 12h.1",
  }[id];
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
