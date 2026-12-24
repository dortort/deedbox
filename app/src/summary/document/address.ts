/** Leads from paper into the app, so it has to be whole. */
export function appAddress(path: string): string {
  return `${new URL(import.meta.env.BASE_URL, document.baseURI).href}#${path}`;
}
