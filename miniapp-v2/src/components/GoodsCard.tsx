import type { ReactNode } from "react";

const DANGER_CHIPS = new Set(["Bekor qilingan", "Qaytarilgan"]);

/**
 * Generic goods row: optional leading icon, title, subtitle, optional right-side amount and status chips.
 * Renders as a row-card; with `onClick` it becomes a button-like card.
 */
export function GoodsCard({
  icon,
  title,
  subtitle,
  amount,
  chips,
  onClick,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  amount?: ReactNode;
  chips?: string[];
  onClick?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      className={["row-card", "goods-card", onClick ? "is-clickable" : ""].filter(Boolean).join(" ")}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="goods-card-head">
        {icon ? <div className="goods-card-ico">{icon}</div> : null}
        <div className="row-body">
          <span className="row-title">{title}</span>
          {subtitle ? <span className="row-sub">{subtitle}</span> : null}
          {chips?.length ? (
            <span className="card-chips">
              {chips.map((chip) => (
                <span key={chip} className={DANGER_CHIPS.has(chip) ? "chip chip-danger" : "chip"}>
                  {chip}
                </span>
              ))}
            </span>
          ) : null}
        </div>
        {amount != null ? <span className="row-amount">{amount}</span> : null}
      </div>
      {children}
    </div>
  );
}
