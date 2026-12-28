/**
 * The code editor's tab, pinned beside Watch: it can't be closed, says how many things are open in the editor, and goes
 * back to them as they were.
 */

import { Code2 } from "lucide-preact";
import { functionLabel, functionsOpen, NO_FUNCTION } from "../../lib/codeWorkspace";
import { editorHash } from "../../lib/tabs";
import { openedInEditor, tabs } from "../../state";
import { Icon } from "../Icon";
import { PINNED_TAB, PINNED_TAB_LINK } from "../look";

const EMPTY = "Read functions, state machines and S3 files together";

export function EditorTab({ isOn }: { isOn: boolean }) {
  const things = functionsOpen(NO_FUNCTION, openedInEditor());
  return (
    <div class={`${PINNED_TAB} aa-tab-editor${isOn ? " aa-on" : ""}`}>
      <a
        role="tab"
        aria-selected={isOn}
        href={editorHash(tabs.value)}
        class={PINNED_TAB_LINK}
        title={things.length ? `Open in it: ${things.map(functionLabel).join(", ")}` : EMPTY}
      >
        <Icon of={Code2} alone size={16} />
        <span>{things.length ? `Code editor · ${things.length}` : "Code editor"}</span>
      </a>
    </div>
  );
}
