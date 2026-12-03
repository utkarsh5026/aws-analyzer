/**
 * The plain-JSON twin of a live stream's address, which the page polls when a proxy holds the stream back:
 * api/live/<service>/<feed>?name=x becomes api/live/<service>/<feed>/poll?name=x&after=<n>.
 */
export function pollAddress(path: string, after: number): string {
  const [where, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set("after", String(after));
  return `${where}/poll?${params.toString()}`;
}
