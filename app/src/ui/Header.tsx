import type { ReactNode } from "react";

/** heading: the title is the screen's h1 (a pushed screen with no headline of its own). 52px bar: optional "‹ Back" (44px target), a centred 17px title, an optional right icon button. The only sticky thing on a pushed screen. */
export function Header({ title, onBack, backHref, right, heading = false }: { title: string; onBack?: () => void; backHref?: string; right?: ReactNode; heading?: boolean }) {
  const back = (
    <>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      Back
    </>
  );
  return (
    <header className="ui-header" data-chrome="header">
      <span className="ui-header-side">
        {onBack ? <button type="button" className="ui-back" onClick={onBack}>{back}</button> : backHref ? <a className="ui-back" href={backHref}>{back}</a> : null}
      </span>
      {heading ? <h1 className="ui-header-title">{title}</h1> : <span className="ui-header-title">{title}</span>}
      <span className="ui-header-side is-right">{right}</span>
    </header>
  );
}
