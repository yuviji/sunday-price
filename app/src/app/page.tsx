import { redirect } from "next/navigation";

/** "/" opens the weekend replay (scope B: the landing needs no wallet). Live quotes stay at /NVDAx and the rest. */
export default function Home() {
  redirect("/replay");
}
