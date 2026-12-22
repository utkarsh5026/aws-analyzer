/** The icon of a kind of thing running in a VPC: its AWS service's, else a line drawing. The map and the list share it. */

import { Box, Database, type LucideIcon, Network, Server } from "lucide-preact";
import { Icon } from "../Icon";

const SERVICE_ICONS: Record<string, string> = { lambda: "lambda", opensearch: "opensearch", sagemaker: "sagemaker" };
const KIND_ICONS: Record<string, LucideIcon> = { instance: Server, rds: Database, load_balancer: Network };

export function ThingIcon({ kind }: { kind: string }) {
  const service = SERVICE_ICONS[kind];
  if (service) return <img src={`static/icons/${service}.svg`} alt="" />;
  return <Icon of={KIND_ICONS[kind] ?? Box} size={13} />;
}
