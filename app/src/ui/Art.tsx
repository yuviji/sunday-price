/* eslint-disable @next/next/no-img-element */

/** Display slots (PLACEMENT.md): state 96/120, spot 200/240, picker 240/280 px at phone / desktop width. */
const SLOT = { state: 120, spot: 240, picker: 280 } as const;
export type ArtSlot = keyof typeof SLOT;

/** One letterpress still from public/art, straight on the paper: @1x/@2x by srcset, explicit size, no frame or filter. */
export function Art({ name, alt, slot, className = "" }: { name: string; alt: string; slot: ArtSlot; className?: string }) {
  return (
    <img
      className={`ui-art art-${slot} ${className}`.trim()}
      src={`/art/${name}@1x.webp`}
      srcSet={`/art/${name}@1x.webp 1x, /art/${name}@2x.webp 2x`}
      width={SLOT[slot]}
      height={SLOT[slot]}
      alt={alt}
      decoding="async"
    />
  );
}
