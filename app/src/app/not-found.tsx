import type { Metadata } from "next";

export const metadata: Metadata = { title: "No page here" };

export default function NotFound() {
  return (
    <main className="page">
      <header className="h-head">
        <h1 className="h-title">No page here</h1>
        <p className="h-sub">Check the stock&apos;s symbol, like NVDAx.</p>
      </header>
      <p className="s-more">
        <a href="/replay">Weekends</a>
        <a href="/stocks">Every stock token</a>
      </p>
    </main>
  );
}
