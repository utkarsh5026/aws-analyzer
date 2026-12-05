/**
 * The agent's icon: an answer with a footnote mark beside it, since every fact the agent states points to the tool
 * call it came from. Drawn on Lucide's 24-unit grid with its stroke, so it sits beside Lucide's icons and goes
 * wherever one does (`<AgentIcon size={15} />`, a tab's hover card).
 */

import { createLucideIcon } from "lucide-preact";

export const AgentIcon = createLucideIcon("agent-answer", [
  ["path", { d: "M12 6H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1.5v3.5L11 18h7a2 2 0 0 0 2-2v-3", key: "bubble" }],
  ["path", { d: "M7 10.5h6", key: "line-1" }],
  ["path", { d: "M7 14h4", key: "line-2" }],
  ["rect", { x: "15", y: "2.5", width: "6.5", height: "6.5", rx: "1.6", key: "note" }],
  ["path", { d: "M18 4.6l.6-.4v3", key: "one" }],
]);
