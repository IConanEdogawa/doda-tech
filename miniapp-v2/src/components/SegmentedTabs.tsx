export type GoodsTab = { id: string; label: string };

/** Horizontal segmented switcher for sections inside one tab. */
export function SegmentedTabs({
  tabs,
  active,
  onSelect,
}: {
  tabs: GoodsTab[];
  active: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="segmented" role="tablist" aria-label="Bo‘limlar">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === active}
          className={tab.id === active ? "segment is-active" : "segment"}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
