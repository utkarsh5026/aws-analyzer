/** A role's ARN or name as other services' pages show it, opening the role's own page. */

import { rolePage } from "../lib/iam";

export function RoleName({ role }: { role: string }) {
  if (!role) return <>none</>;
  return (
    <a href={rolePage(role.split("/").at(-1) ?? role)}>
      <code>{role}</code>
    </a>
  );
}
