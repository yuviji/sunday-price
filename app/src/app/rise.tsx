import type { CSSProperties } from "react";

/** A figure that sets itself in, one character at a time. The text is unchanged for readers and copy. */
export function Rise({ text }: { text: string }) {
  return (
    <>
      {[...text].map((c, i) => (
        <span key={i} className="ch" style={{ "--c": i } as CSSProperties}>
          {c}
        </span>
      ))}
    </>
  );
}
