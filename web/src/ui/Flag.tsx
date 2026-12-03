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

const FLAG_PIC = [
  "aa-flag-pic tw:inline-block tw:flex-none tw:w-4.5 tw:h-3 tw:rounded-xs tw:[vertical-align:-1px]",
  "tw:[box-shadow:0_0_0_1px_rgba(43,38,34,.14)] tw:[object-fit:cover]",
].join(" ");
const FLAG_PIC_NONE = [
  "aa-flag-pic-none tw:inline-grid tw:[place-items:center] tw:bg-paper-2 tw:text-muted",
  "tw:[box-shadow:none]",
].join(" ");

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

/** The flag of `country` (an ISO code), or a globe; `large` for a field's face. */
export function Flag({ country, large = false }: { country: string; large?: boolean }) {
  const source = flagSource(country);
  const className = large ? `${FLAG_PIC} aa-flag-pic-large tw:w-5.5 tw:h-[15px]` : FLAG_PIC;
  if (!source) {
    return (
      <span class={`${className} ${FLAG_PIC_NONE}`} aria-hidden="true">
        <Globe size={large ? 13 : 11} strokeWidth={2} />
      </span>
    );
  }
  return <img class={className} src={source} alt="" aria-hidden="true" />;
}
