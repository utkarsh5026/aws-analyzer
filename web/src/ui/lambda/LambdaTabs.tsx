/**
 * Lambda's two pages as tabs, Functions and Code editor: the row over the function list, and the same tabs in the code
 * editor's own bar. The code editor has one tab of the app's, so its tab here goes to that one with the functions open
 * in it, and Functions goes back to the list that's open.
 */

import { Code2, List } from "lucide-preact";
import { functionsOpen, NO_FUNCTION, workspaceRoute } from "../../lib/codeWorkspace";
import { listPage } from "../../lib/functionList";
import { editorTab, openFunctionList, openInCodeEditor } from "../../state";
import { type ServiceTab, ServiceTabs, TabLinks } from "../ServiceTabs";

const FUNCTIONS = "functions";
const EDITOR = "editor";

function lambdaTabs(): ServiceTab[] {
  return [
    {
      key: FUNCTIONS,
      label: "Functions",
      icon: List,
      about: "Which functions are there, and which need a look?",
      shows: ["Every function in the region, the failing ones first", "Calls, errors, run time and cost of each"],
      reads: "Lambda's settings and CloudWatch's numbers",
      href: listPage(""),
      onOpen: openFunctionList,
    },
    {
      key: EDITOR,
      label: "Code editor",
      icon: Code2,
      about: "How do these functions' code fit together?",
      shows: ["Any functions' code side by side, read-only", "One search, and the agent, over all of it"],
      reads: "Each function's package, once",
      href: workspaceRoute(),
      count: functionsOpen(NO_FUNCTION, editorTab() ?? {}).length,
      onOpen: () => openInCodeEditor({}),
    },
  ];
}

/** The row over the function list. */
export function LambdaTabs() {
  return <ServiceTabs name="Lambda" home={listPage("")} tabs={lambdaTabs()} on={FUNCTIONS} />;
}

/** The same tabs, for the code editor's own bar. */
export function EditorTabs() {
  return <TabLinks label="Lambda's pages" tabs={lambdaTabs()} on={EDITOR} />;
}
