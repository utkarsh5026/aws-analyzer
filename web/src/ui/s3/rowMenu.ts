/**
 * The menu a right-click on a line of the S3 browser opens: the file, folder or bucket in a tab of its own (one of the
 * page's, or the web browser's), its s3:// path to copy, and for a file its download.
 */

import { objectAddress } from "../../api/s3files";
import type { BrowsedEntry } from "../../api/types";
import { copyText } from "../../blocks/actions";
import { isTextFile } from "../../lib/editorThings";
import { filePage } from "../../lib/filePage";
import { openInNewTab } from "../../state";
import { openS3InEditor } from "../editor/useS3Texts";
import type { MenuItem } from "../TabMenu";

function download(entry: BrowsedEntry) {
  const link = document.createElement("a");
  link.href = objectAddress(entry.uri, true);
  link.download = entry.name;
  link.click();
}

/** The menu's items for an entry; `href` is where a click on its line goes, which a folder's tab shows. */
export function rowMenuItems(entry: BrowsedEntry, href: string): MenuItem[] {
  const isFile = entry.kind === "file";
  const target = isFile ? filePage(entry.uri) : href;
  const items: MenuItem[] = [
    { label: "Open in new tab", act: () => openInNewTab(target) },
    { label: "Open in new browser tab", act: () => window.open(target, "_blank", "noopener") },
    { divider: true },
    { label: "Copy S3 path", act: () => copyText(entry.uri) },
  ];
  if (isFile && isTextFile(entry.name) && !entry.archived) {
    items.splice(2, 0, { label: "Open in the code editor", act: () => openS3InEditor(entry.uri) });
  }
  if (isFile) items.push({ label: "Download", disabled: entry.archived, act: () => download(entry) });
  return items;
}
