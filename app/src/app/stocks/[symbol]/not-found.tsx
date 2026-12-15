import type { Metadata } from "next";
import { Art } from "../../../ui/Art.tsx";
import { ButtonLink } from "../../../ui/Button.tsx";

export const metadata: Metadata = { title: "No such stock" };

/** A symbol that matches none of the stock tokens on Solana. */
export default function NoMatch() {
  return (
    <main className="page lone">
      <title>No such stock</title>
      <Art name="empty-nomatch" slot="spot" alt="A magnifying glass over an empty spot" />
      <h1 className="t-head">No stock token by that name.</h1>
      <ButtonLink href="/stocks">See every stock</ButtonLink>
    </main>
  );
}
