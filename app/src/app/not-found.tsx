import type { Metadata } from "next";

export const metadata: Metadata = { title: "We don't print that one." };

export default function NotFound() {
  return (
    <main className="page lone">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="print lone-art" src="/art/state-not-found-ink@2x.webp" width={280} height={280} alt="" aria-hidden="true" />
      <h1 className="t-head">We don&rsquo;t print that one.</h1>
      <a className="link" href="/stocks">
        See every stock
      </a>
    </main>
  );
}
