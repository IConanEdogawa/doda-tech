import { Navigate, useNavigate } from "react-router-dom";

import { featurePath, featuresFor, visibleTabs } from "../catalog";
import { FeatureIcon } from "../components/Icons";
import { EmptyState } from "../components/States";
import { SummaryCards } from "../components/SummaryCards";
import { useSession } from "../session";
import "../home.css";

const ACTIONS = [
  ["expense", "+ Xarajat"],
  ["pick", "✓ Yuk olindi"],
  ["sale", "+ Sotuv"],
  ["customer-pay", "+ Mijoz to‘lovi"],
  ["card-pay", "Karta to‘lovi"],
  ["new-purchase", "+ Yangi xarid"],
] as const;

export function HomePage() {
  const session = useSession();
  const navigate = useNavigate();
  const items = featuresFor("home", session);
  if (items.length === 0) {
    const next = visibleTabs(session)[0];
    return next ? <Navigate to={next.path} replace /> : <EmptyState title="Bu bo‘limga ruxsat yo‘q." />;
  }
  const allowed = new Set(items.map((item) => item.id));
  const actions = ACTIONS.filter(([id]) => allowed.has(id));
  const search = items.find((item) => item.id === "search");

  return (
    <>
      {search ? (
        <input
          className="input search-bar"
          readOnly
          aria-label="Qidiruv"
          placeholder="Qidiruv: buyurtma, model, mijoz, karta…"
          onClick={() => navigate(featurePath(search))}
          onKeyDown={(event) => {
            if (event.key === "Enter") navigate(featurePath(search));
          }}
        />
      ) : null}
      <SummaryCards />
      {actions.length > 0 ? (
        <section className="section">
          <h2 className="section-title">Tezkor amallar</h2>
          <div className="action-grid">
            {actions.map(([id, label]) => (
              <button type="button" className="action-btn" key={id} onClick={() => navigate(`/bosh/${id}`)}>
                <FeatureIcon id={id} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
