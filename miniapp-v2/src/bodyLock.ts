let locks = 0;
let previous = "";

/** Nested sheets share one body scroll lock so a leftover overlay cannot freeze the Mini App. */
export function lockBodyScroll(): () => void {
  if (locks === 0) {
    previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  locks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    locks = Math.max(0, locks - 1);
    if (locks === 0) document.body.style.overflow = previous === "hidden" ? "" : previous;
  };
}
