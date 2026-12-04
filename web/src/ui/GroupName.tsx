/**
 * A help() group's name with a Lucide line drawing in place of the emoji the View gives it (lib/groupTitle), in the
 * sidebar, on a service's page and in the breadcrumbs. A mark it has no drawing for is left out.
 */

import type { LucideIcon } from "lucide-preact";
import {
  Activity,
  Archive,
  Boxes,
  Brain,
  CircleQuestionMark,
  Cloud,
  Compass,
  Cylinder,
  DoorOpen,
  Download,
  Dumbbell,
  Eye,
  FileText,
  FlaskConical,
  FolderOpen,
  Hand,
  History,
  Inbox,
  KeyRound,
  Landmark,
  Laptop,
  Library,
  ListTree,
  Lock,
  Map as MapIcon,
  MessageSquare,
  Microscope,
  MousePointerClick,
  Package,
  Phone,
  PiggyBank,
  Play,
  Plug,
  Receipt,
  Ruler,
  Search,
  Settings2,
  Sheet,
  SquareFunction,
  Stethoscope,
  Table2,
  TrendingUp,
  Workflow,
  Wrench,
} from "lucide-preact";
import { groupTitle } from "../lib/groupTitle";
import { Icon } from "./Icon";

const ICON_OF_MARK: Record<string, LucideIcon> = {
  "🗂": Table2,
  "👀": Eye,
  "🔬": Microscope,
  "🖱": MousePointerClick,
  "🧭": Compass,
  "🐼": Sheet,
  "❓": CircleQuestionMark,
  "💬": MessageSquare,
  "✋": Hand,
  "🔎": Search,
  "🧠": Brain,
  "🔑": KeyRound,
  "🔒": Lock,
  "🧰": Wrench,
  "🔌": Plug,
  "🔀": Workflow,
  "🏃": Activity,
  "🚪": DoorOpen,
  "📞": Phone,
  "📇": ListTree,
  λ: SquareFunction,
  "🩺": Stethoscope,
  "▶": Play,
  "📦": Package,
  "🏛": Landmark,
  "🧾": Receipt,
  "📚": Library,
  "🪣": Cylinder,
  "📂": FolderOpen,
  "💰": PiggyBank,
  "🕘": History,
  "📄": FileText,
  "⬇": Download,
  "💻": Laptop,
  "🐍": Boxes,
  "☁": Cloud,
  "🏋": Dumbbell,
  "🧪": FlaskConical,
  "📈": TrendingUp,
  "⚙": Settings2,
  "📥": Inbox,
  "📏": Ruler,
  "🗺": MapIcon,
  "🗄": Archive,
};

export function GroupName({ group }: { group: string }) {
  const { mark, words } = groupTitle(group);
  const drawing = ICON_OF_MARK[mark];
  return (
    <>
      {drawing ? <Icon of={drawing} /> : null}
      {words}
    </>
  );
}
