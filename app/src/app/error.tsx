"use client";

export default function Error({ reset }: { reset: () => void }) {
  return (
    <main className="page">
      <header className="h-head">
        <h1 className="h-title">This page didn&apos;t load</h1>
        <p className="h-sub">One of our data sources didn&apos;t answer.</p>
      </header>
      <p className="s-more">
        <button type="button" className="secondary button-link" onClick={reset}>
          Try again
        </button>
      </p>
    </main>
  );
}
