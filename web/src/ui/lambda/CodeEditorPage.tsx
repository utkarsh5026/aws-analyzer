/**
 * The code editor's own page (#/lambda_functions/editor): several functions' code at once, in one tab of the page's
 * that every function opened joins (state.ts's openInCodeEditor). It fills the window under the row of tabs, and the
 * files open in it are kept, so leaving the tab and coming back finds them as they were.
 */

import { useEffect } from "preact/hooks";
import type { LineMark } from "../../api/code";
import { NO_FUNCTION } from "../../lib/codeWorkspace";
import { titleCount } from "../../lib/tabStatus";
import { unseen } from "../../tabActivity";
import { CodeEditor } from "./CodeEditor";

const NO_MARKS: LineMark[] = [];

export function CodeEditorPage({ args }: { args: Record<string, string> }) {
  const waiting = unseen.value.size;
  useEffect(() => {
    document.title = `${titleCount(waiting)}Code editor · Lambda · aws-analyzer`;
  }, [waiting]);
  return <CodeEditor name={NO_FUNCTION} args={args} page={null} marks={NO_MARKS} />;
}
