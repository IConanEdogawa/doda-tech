import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { Glyph } from "./Glyph";

/** Prototype "Yuqori menyu": optional back square, large Manrope title, optional right-side pill. */
export function PageHead({
  title,
  subtitle,
  back,
  right,
  brand,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: boolean | string;
  right?: ReactNode;
  brand?: boolean;
}) {
  const navigate = useNavigate();
  const goBack = () => {
    if (typeof back === "string") navigate(back);
    else if (window.history.length > 1) navigate(-1);
    else navigate("/");
  };
  return (
    <header className={brand ? "page-head is-brand" : "page-head"}>
      {back ? (
        <button type="button" className="page-back" aria-label="Orqaga" onClick={goBack}>
          <Glyph name="ChevronLeft" size={22} />
        </button>
      ) : null}
      <div className="page-head-text">
        {brand ? <div className="page-brand">{title}</div> : <h1 className="page-title">{title}</h1>}
        {subtitle ? <div className="page-subtitle">{subtitle}</div> : null}
      </div>
      {right ? <div className="page-head-right">{right}</div> : null}
    </header>
  );
}

const UZ_MONTHS = ["Yanvar", "Fevral", "Mart", "Aprel", "May", "Iyun", "Iyul", "Avgust", "Sentabr", "Oktabr", "Noyabr", "Dekabr"];

export function MonthPill() {
  return <span className="pill">{UZ_MONTHS[new Date().getMonth()]}</span>;
}
