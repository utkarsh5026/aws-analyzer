/** A class attribute from parts, leaving out the ones that are false or empty: `classes("tw:p-2", isOpen && "aa-open")`. */
export function classes(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
