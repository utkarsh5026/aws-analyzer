/**
 * AWS's regions as the page shows them: each with the place AWS names it after (Tokyo, Ireland), its country and flag,
 * and its code, searched by any of them. Also what a region picker needs, all pure: a region found in a pasted ARN,
 * console link or endpoint, the closest codes to one that isn't a region, and the picker's lines for what's typed.
 * A code the table doesn't know still works everywhere: it shows as itself, so a new region needs no release.
 */

/** The picker's value for every region (the function list's `region=all`). */
export const EVERY_REGION = "all";

export type Area = "Americas" | "Europe" | "Asia Pacific" | "Middle East & Africa" | "Other";

/** The areas in the order the picker lists them. */
export const AREAS: Area[] = ["Americas", "Europe", "Asia Pacific", "Middle East & Africa", "Other"];

export interface Region {
  code: string;
  /** What AWS names it after: a city (Tokyo), else a country or part of one (Ireland, Canada Central). */
  place: string;
  country: string;
  /** The country's ISO code, for its flag ('' when unknown). */
  flag: string;
  area: Area;
  /** Whether an account has to turn it on before using it. */
  optIn: boolean;
  /** AWS's own name, as the console shows it: 'Asia Pacific (Tokyo)'. */
  awsName: string;
  /** Other names it's found by: the city of a region AWS names after its country (Dublin for Ireland). */
  also: string[];
}

type Row = [
  code: string,
  place: string,
  country: string,
  flag: string,
  optIn: boolean,
  awsName: string,
  also?: string[],
];

const ROWS: Row[] = [
  ["us-east-1", "N. Virginia", "United States", "US", false, "US East (N. Virginia)", ["Virginia"]],
  ["us-east-2", "Ohio", "United States", "US", false, "US East (Ohio)"],
  ["us-west-1", "N. California", "United States", "US", false, "US West (N. California)", ["California"]],
  ["us-west-2", "Oregon", "United States", "US", false, "US West (Oregon)"],
  ["ca-central-1", "Canada Central", "Canada", "CA", false, "Canada (Central)", ["Montréal"]],
  ["ca-west-1", "Calgary", "Canada", "CA", true, "Canada West (Calgary)"],
  ["mx-central-1", "Mexico Central", "Mexico", "MX", true, "Mexico (Central)"],
  ["sa-east-1", "São Paulo", "Brazil", "BR", false, "South America (São Paulo)"],
  ["eu-west-1", "Ireland", "Ireland", "IE", false, "Europe (Ireland)", ["Dublin"]],
  ["eu-west-2", "London", "United Kingdom", "GB", false, "Europe (London)", ["UK", "Britain"]],
  ["eu-west-3", "Paris", "France", "FR", false, "Europe (Paris)"],
  ["eu-central-1", "Frankfurt", "Germany", "DE", false, "Europe (Frankfurt)"],
  ["eu-central-2", "Zurich", "Switzerland", "CH", true, "Europe (Zurich)"],
  ["eu-north-1", "Stockholm", "Sweden", "SE", false, "Europe (Stockholm)"],
  ["eu-south-1", "Milan", "Italy", "IT", true, "Europe (Milan)"],
  ["eu-south-2", "Spain", "Spain", "ES", true, "Europe (Spain)", ["Aragón"]],
  ["ap-northeast-1", "Tokyo", "Japan", "JP", false, "Asia Pacific (Tokyo)"],
  ["ap-northeast-2", "Seoul", "South Korea", "KR", false, "Asia Pacific (Seoul)", ["Korea"]],
  ["ap-northeast-3", "Osaka", "Japan", "JP", false, "Asia Pacific (Osaka)"],
  ["ap-east-1", "Hong Kong", "Hong Kong", "HK", true, "Asia Pacific (Hong Kong)"],
  ["ap-east-2", "Taipei", "Taiwan", "TW", true, "Asia Pacific (Taipei)"],
  ["ap-south-1", "Mumbai", "India", "IN", false, "Asia Pacific (Mumbai)"],
  ["ap-south-2", "Hyderabad", "India", "IN", true, "Asia Pacific (Hyderabad)"],
  ["ap-southeast-1", "Singapore", "Singapore", "SG", false, "Asia Pacific (Singapore)"],
  ["ap-southeast-2", "Sydney", "Australia", "AU", false, "Asia Pacific (Sydney)"],
  ["ap-southeast-3", "Jakarta", "Indonesia", "ID", true, "Asia Pacific (Jakarta)"],
  ["ap-southeast-4", "Melbourne", "Australia", "AU", true, "Asia Pacific (Melbourne)"],
  ["ap-southeast-5", "Malaysia", "Malaysia", "MY", true, "Asia Pacific (Malaysia)", ["Kuala Lumpur"]],
  ["ap-southeast-6", "New Zealand", "New Zealand", "NZ", true, "Asia Pacific (New Zealand)", ["Auckland"]],
  ["ap-southeast-7", "Thailand", "Thailand", "TH", true, "Asia Pacific (Thailand)", ["Bangkok"]],
  ["me-south-1", "Bahrain", "Bahrain", "BH", true, "Middle East (Bahrain)"],
  ["me-central-1", "UAE", "United Arab Emirates", "AE", true, "Middle East (UAE)", ["Emirates"]],
  ["il-central-1", "Tel Aviv", "Israel", "IL", true, "Israel (Tel Aviv)"],
  ["af-south-1", "Cape Town", "South Africa", "ZA", true, "Africa (Cape Town)"],
];

const AREA_OF_PREFIX: Record<string, Area> = {
  us: "Americas",
  ca: "Americas",
  mx: "Americas",
  sa: "Americas",
  eu: "Europe",
  ap: "Asia Pacific",
  me: "Middle East & Africa",
  il: "Middle East & Africa",
  af: "Middle East & Africa",
};

/** A region's code anywhere in a text: two letters, an optional -gov / -iso part, a direction and a number. */
const CODE_IN_TEXT = /(?<![a-z0-9])([a-z]{2}(?:-gov|-iso[a-z]?)?-[a-z]+-\d{1,2})(?![a-z0-9])/;
const CODE_PARAMETER = /[?&#]region=([a-z0-9-]+)/;
const WHOLE_CODE = new RegExp(`^${CODE_IN_TEXT.source}$`);
const CLOSEST_MOST = 3;
const RECENT_MOST = 3;

const CODE_EXACT = 1000;
const FLAG_EXACT = 900;
const CODE_STARTS = 800;
const PLACE_STARTS = 700;
const ALSO_STARTS = 650;
const COUNTRY_STARTS = 600;
const WORD_STARTS = 300;
const INSIDE = 100;

function areaOf(code: string): Area {
  return AREA_OF_PREFIX[code.slice(0, 2)] ?? "Other";
}

export const REGIONS: Region[] = ROWS.map(([code, place, country, flag, optIn, awsName, also = []]) => ({
  code,
  place,
  country,
  flag,
  area: areaOf(code),
  optIn,
  awsName,
  also,
}));

const BY_CODE = new Map(REGIONS.map((region) => [region.code, region]));

/** The region with this code: from the table, else one that shows as its code. */
export function regionOf(code: string): Region {
  const known = BY_CODE.get(code);
  if (known) return known;
  return { code, place: code, country: "", flag: "", area: areaOf(code), optIn: false, awsName: code, also: [] };
}

/** A region in words: 'Tokyo (ap-northeast-1)', or its code alone when the table doesn't know it. */
export function regionWords(code: string): string {
  const region = regionOf(code);
  return region.place === code ? code : `${region.place} (${code})`;
}

export function isKnownRegion(code: string): boolean {
  return BY_CODE.has(code);
}

/** Whether a text is a region's code as a whole ('eu-west-1', 'us-gov-west-1'), known or not. */
export function isRegionCode(text: string): boolean {
  return WHOLE_CODE.test(text.trim().toLowerCase());
}

/** The region a pasted ARN, console link or endpoint names ('region=' first): null when it names none. */
export function regionIn(text: string): string | null {
  const lower = text.toLowerCase();
  const named = lower.match(CODE_PARAMETER)?.[1];
  if (named && isRegionCode(named)) return named;
  return lower.match(CODE_IN_TEXT)?.[1] ?? null;
}

/** The regions to offer for these codes (every one in the table when none are given), in the table's order. */
export function regionsFor(codes?: readonly string[]): Region[] {
  if (!codes?.length) return REGIONS;
  const wanted = new Set(codes);
  const known = REGIONS.filter((region) => wanted.has(region.code));
  const unknown = [...wanted].filter((code) => !BY_CODE.has(code)).sort();
  return [...known, ...unknown.map(regionOf)];
}

/** Lowercase without accents, so 'sao' finds São Paulo and 'zurich' Zürich. */
function plain(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function startsAWord(text: string, word: string): boolean {
  return text.split(/[\s().,-]+/).some((part) => part.startsWith(word));
}

/** How well a region matches one plain word: its code or flag whole, then the start of a name; 0 when it doesn't. */
function wordScore(region: Region, word: string): number {
  const code = region.code;
  if (code === word) return CODE_EXACT;
  if (plain(region.flag) === word) return FLAG_EXACT;
  if (code.startsWith(word)) return CODE_STARTS;
  if (plain(region.place).startsWith(word)) return PLACE_STARTS;
  if (region.also.some((name) => plain(name).startsWith(word))) return ALSO_STARTS;
  if (plain(region.country).startsWith(word)) return COUNTRY_STARTS;
  const names = plain([region.place, region.country, region.awsName, region.area, ...region.also].join(" "));
  if (startsAWord(names, word)) return WORD_STARTS;
  return code.includes(word) || names.includes(word) ? INSIDE : 0;
}

/** The regions matching every word typed, best first (then in the table's order); every region for nothing typed. */
export function rankRegions(regions: readonly Region[], query: string): Region[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...regions];
  const scored: { region: Region; score: number; place: number }[] = [];
  regions.forEach((region, place) => {
    const scores = words.map((word) => wordScore(region, word));
    if (scores.every(Boolean)) scored.push({ region, score: scores.reduce((sum, score) => sum + score, 0), place });
  });
  scored.sort((a, b) => b.score - a.score || a.place - b.place);
  return scored.map((each) => each.region);
}

/** The regions whose code is closest to one that isn't a region: the same area and direction, else the same area. */
export function closeRegions(regions: readonly Region[], code: string): Region[] {
  const lower = code.trim().toLowerCase();
  const family = lower.split("-").slice(0, 2).join("-");
  const sameFamily = regions.filter((region) => region.code.startsWith(`${family}-`));
  const close = sameFamily.length ? sameFamily : regions.filter((region) => region.code.startsWith(lower.slice(0, 3)));
  return close.slice(0, CLOSEST_MOST);
}

/** The regions picked lately, newest first, with `code` put first. */
export function withRecent(recent: readonly string[], code: string): string[] {
  if (!code || code === EVERY_REGION) return [...recent];
  return [code, ...recent.filter((each) => each !== code)].slice(0, RECENT_MOST);
}

/** One line of the picker: every region, a region, or a code as typed (one the table doesn't know). */
export type RegionLine = { kind: "every" } | { kind: "region"; region: Region } | { kind: "typed"; code: string };

export interface LineGroup {
  title: string;
  lines: RegionLine[];
}

export interface PickerLines {
  groups: LineGroup[];
  /** What was typed when nothing matches it ('' when something does). */
  missed: string;
  /** The region found in a pasted ARN or link ('' when the text wasn't one). */
  pasted: string;
}

export interface LineOptions {
  query: string;
  /** The server's own region, offered first ('' when boto3 has none). */
  yours: string;
  recent: readonly string[];
  allowAll: boolean;
}

/** The value a line picks. */
export function lineValue(line: RegionLine): string {
  if (line.kind === "every") return EVERY_REGION;
  return line.kind === "region" ? line.region.code : line.code;
}

function regionLine(code: string, regions: readonly Region[]): RegionLine {
  const offered = regions.find((region) => region.code === code);
  return offered ? { kind: "region", region: offered } : { kind: "typed", code };
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "es"}`;
}

function startingLines(regions: readonly Region[], options: LineOptions): LineGroup[] {
  const offered = new Set(regions.map((region) => region.code));
  const suggested: RegionLine[] = options.allowAll ? [{ kind: "every" }] : [];
  const first = [options.yours, ...options.recent].filter((code, index, all) => code && all.indexOf(code) === index);
  for (const code of first) {
    if (offered.has(code)) suggested.push(regionLine(code, regions));
  }
  const groups: LineGroup[] = suggested.length ? [{ title: "Suggested", lines: suggested }] : [];
  for (const area of AREAS) {
    const inArea = regions.filter((region) => region.area === area);
    if (inArea.length) groups.push({ title: area, lines: inArea.map((region) => ({ kind: "region", region })) });
  }
  return groups;
}

function searchedLines(regions: readonly Region[], text: string): PickerLines {
  const hits = rankRegions(regions, text);
  const typed = text.toLowerCase();
  const isNewCode = isRegionCode(typed) && !regions.some((region) => region.code === typed);
  const groups: LineGroup[] = [];
  if (isNewCode) groups.push({ title: "Use as typed", lines: [{ kind: "typed", code: typed }] });
  if (hits.length) {
    groups.push({ title: plural(hits.length, "match"), lines: hits.map((region) => ({ kind: "region", region })) });
    return { groups, missed: "", pasted: "" };
  }
  const close = /^[a-z]{2}-/.test(typed) ? closeRegions(regions, typed) : [];
  if (close.length) groups.push({ title: "Did you mean", lines: close.map((region) => ({ kind: "region", region })) });
  return { groups, missed: isNewCode ? "" : text, pasted: "" };
}

/** The picker's lines for what's typed: suggestions then every area, matches, a pasted ARN's region, or near codes. */
export function pickerLines(regions: readonly Region[], options: LineOptions): PickerLines {
  const text = options.query.trim();
  if (!text) return { groups: startingLines(regions, options), missed: "", pasted: "" };
  const pasted = regionIn(text);
  if (pasted && pasted !== text.toLowerCase()) {
    return { groups: [{ title: "From what you pasted", lines: [regionLine(pasted, regions)] }], missed: "", pasted };
  }
  return searchedLines(regions, text);
}
