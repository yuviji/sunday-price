/** Opens a folded fine-print section before the link scrolls to it. */
export function openFold(id: string) {
  const el = document.getElementById(id);
  if (el instanceof HTMLDetailsElement) el.open = true;
}
