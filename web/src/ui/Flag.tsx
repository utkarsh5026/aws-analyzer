/**
 * A region's flag: the country's flag drawn from country-flag-icons' SVG (only the countries AWS has regions in are
 * bundled), as an <img> of a data: URL, so no markup is put in the page. A region the table doesn't know, and every
 * region, get a globe instead. Flags never carry meaning alone: the place and code are always beside them.
 */

import {
  AE,
  AU,
  BH,
  BR,
  CA,
  CH,
  DE,
  ES,
  FR,
  GB,
  HK,
  ID,
  IE,
  IL,
  IN,
  IT,
  JP,
  KR,
  MX,
  MY,
  NZ,
  SE,
  SG,
  TH,
  TW,
  US,
  ZA,
} from "country-flag-icons/string/3x2";
import { Globe } from "lucide-preact";

const DRAWINGS: Record<string, string> = {
  AE,
  AU,
  BH,
  BR,
  CA,
  CH,
  DE,
  ES,
  FR,
  GB,
  HK,
  ID,
  IE,
  IL,
  IN,
  IT,
  JP,
  KR,
  MX,
  MY,
  NZ,
  SE,
  SG,
  TH,
  TW,
  US,
  ZA,
};

const sources = new Map<string, string>();

/** The flag's picture as a data: URL ('' for a country without one). */
export function flagSource(country: string): string {
  const drawing = DRAWINGS[country];
  if (!drawing) return "";
  let source = sources.get(country);
  if (!source) {
    source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawing)}`;
    sources.set(country, source);
  }
  return source;
}

const FLAG = "tw:flex-none tw:rounded-[2px] tw:align-[-1px] tw:object-cover";
const FLAG_PICTURE = "tw:inline-block tw:shadow-[0_0_0_1px_rgba(43,38,34,.14)]";
const NO_FLAG = "tw:inline-grid tw:place-items-center tw:bg-paper-2 tw:text-muted";

/** The flag of `country` (an ISO code), or a globe; `large` for a field's face. */
export function Flag({ country, large = false }: { country: string; large?: boolean }) {
  const source = flagSource(country);
  const className = `${FLAG} ${large ? "tw:w-[22px] tw:h-[15px]" : "tw:w-[18px] tw:h-3"}`;
  if (!source) {
    return (
      <span class={`${className} ${NO_FLAG}`} aria-hidden="true">
        <Globe size={large ? 13 : 11} strokeWidth={2} />
      </span>
    );
  }
  return <img class={`${className} ${FLAG_PICTURE}`} src={source} alt="" aria-hidden="true" />;
}
