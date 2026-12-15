"use client";

export default function Error({ reset }: { reset: () => void }) {
  return (
    <main className="page lone">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="print lone-art" src="/art/error-inkwell@2x.webp" width={280} height={280} alt="" aria-hidden="true" />
      <h1 className="t-head">The wire&rsquo;s down.</h1>
      <button type="button" className="btn" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
