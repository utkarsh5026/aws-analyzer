/** The button that opens a file in the page's S3 browser, in a tab of its own, with its folder listed beside it. */

import { FolderOpen } from "lucide-preact";
import { browseRoute, parentUri } from "../lib/folder";
import { openInNewTab } from "../state";
import { Icon } from "./Icon";

const ICON_SIZE = 14;

interface OpenInS3Props {
  uri: string;
  class: string;
}

export function OpenInS3({ uri, class: look }: OpenInS3Props) {
  return (
    <button
      type="button"
      class={look}
      title="See it in its folder, in a new tab"
      onClick={() => openInNewTab(browseRoute({ uri: parentUri(uri), file: uri }))}
    >
      <Icon of={FolderOpen} size={ICON_SIZE} />
      Open in S3
    </button>
  );
}
