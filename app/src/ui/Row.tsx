import type { ReactNode } from "react";

/** A 64px full-bleed row: 40px icon, title, right detail, hairline inset 72px. The whole row is pressable. */
export function Row({ icon, title, sub, detail, href, onClick, current, ...data }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; detail?: ReactNode; href?: string; onClick?: () => void; current?: boolean; [k: `data-${string}`]: string }) {
  const body = (
    <>
      <span className="ui-row-icon" aria-hidden="true">{icon}</span>
      <span className="ui-row-text">
        <span className="ui-row-title">{title}</span>
        {sub && <span className="ui-row-sub">{sub}</span>}
      </span>
      {detail !== undefined && <span className="ui-row-detail">{detail}</span>}
    </>
  );
  const cls = `ui-row${current ? " is-current" : ""}`;
  return href ? (
    <a className={cls} href={href} aria-current={current ? "true" : undefined} {...data}>{body}</a>
  ) : (
    <button type="button" className={cls} onClick={onClick} aria-current={current ? "true" : undefined} {...data}>{body}</button>
  );
}
