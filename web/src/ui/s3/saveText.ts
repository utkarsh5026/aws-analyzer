/**
 * Saves text the page made (a script) as a file in the browser's downloads, through a link to a blob of it.
 */

const LINK_LIFETIME_MS = 1000;

export function saveText(name: string, text: string): void {
  const address = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), LINK_LIFETIME_MS);
}
