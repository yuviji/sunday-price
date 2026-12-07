/** The site's own origin, for og:image and the Share link. Vercel's env when deployed, localhost otherwise. */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
  return host ? `https://${host}` : `http://localhost:${env.PORT || 3000}`;
}
