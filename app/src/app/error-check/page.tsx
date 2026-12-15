import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

/** Throws so the route error page can be screenshotted and scanned. Off (404) unless SP_ERROR_CHECK=1 on the server. */
export default function ErrorCheck() {
  if (process.env.SP_ERROR_CHECK !== "1") notFound();
  throw new Error("error page check");
}
