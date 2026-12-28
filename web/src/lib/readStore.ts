/**
 * What the page has read from its server, by address, and which of it is out of date. Pure, so Vitest checks it.
 *
 * An address that asks afresh (`...&refresh=true&n=2`) is the same thing as the address without it, so its answer
 * takes the place of the older one: going back to a page never brings back what was there before "Read again".
 */

const ASKS_AFRESH = /([?&])refresh=true(?:&n=[^&]*)?(&|$)/;

/** The address of the thing itself, without what asks for it afresh. */
export function plainAddress(address: string): string {
  return address.replace(ASKS_AFRESH, (_, before: string, after: string) => (after ? before : ""));
}

/** The address that has the server read the thing again, past what it keeps itself. */
export function afreshAddress(address: string): string {
  if (ASKS_AFRESH.test(address)) return address;
  return `${address}${address.includes("?") ? "&" : "?"}refresh=true`;
}

interface Kept {
  data: unknown;
  /** When its request was sent, on the store's own clock. */
  sentAt: number;
}

/** A request about to be sent: where to, and when, on the store's own clock. */
export interface Sent {
  address: string;
  sentAt: number;
}

export class ReadStore {
  private kept = new Map<string, Kept>();
  private outdated = new Map<string, number>();
  private sent = new Set<string>();
  private clock = 0;

  /** What was last read of the thing at `address`, out of date or not; null when nothing was. */
  dataAt<T>(address: string): T | null {
    return (this.kept.get(plainAddress(address))?.data as T | undefined) ?? null;
  }

  /** Whether something was read of it and nothing has said since that it's out of date. */
  isCurrent(address: string): boolean {
    const plain = plainAddress(address);
    const found = this.kept.get(plain);
    return found !== undefined && found.sentAt > this.outdatedAt(plain);
  }

  /**
   * Whether showing `address` takes a request. `shown` is the address shown until now: moving from a thing to the same
   * thing asked afresh always does, whichever number it was asked with before.
   */
  isDue(address: string, shown: string | null): boolean {
    if (!this.isCurrent(address)) return true;
    const plain = plainAddress(address);
    if (plain === address) return false;
    const isAskedAgain = shown !== null && shown !== address && plainAddress(shown) === plain;
    return isAskedAgain || !this.sent.has(address);
  }

  /** Notes a request about to be sent; it asks afresh once the thing was said to be out of date. */
  send(address: string): Sent {
    this.sent.add(address);
    this.clock += 1;
    const plain = plainAddress(address);
    const isOutdated = this.outdatedAt(plain) > (this.kept.get(plain)?.sentAt ?? 0);
    return { address: isOutdated ? afreshAddress(address) : address, sentAt: this.clock };
  }

  /** Whether nothing has said, since this request was sent, that what it reads is out of date. */
  isStillGood(sent: Sent): boolean {
    return sent.sentAt > this.outdatedAt(plainAddress(sent.address));
  }

  /** Keeps an answer, unless a request sent after its own was answered first. */
  keep(sent: Sent, data: unknown): void {
    const plain = plainAddress(sent.address);
    const found = this.kept.get(plain);
    if (!found || found.sentAt < sent.sentAt) this.kept.set(plain, { data, sentAt: sent.sentAt });
  }

  /** Says everything whose address starts with `prefix` is out of date: still there to show, read again when shown. */
  outdate(prefix: string): void {
    this.clock += 1;
    this.outdated.set(prefix, this.clock);
  }

  /** Drops what was read of every address that starts with `prefix`. */
  forget(prefix: string): void {
    for (const address of [...this.kept.keys()]) {
      if (address.startsWith(prefix)) this.kept.delete(address);
    }
  }

  private outdatedAt(plain: string): number {
    const times = [...this.outdated].filter(([prefix]) => plain.startsWith(prefix)).map(([, at]) => at);
    return Math.max(0, ...times);
  }
}
