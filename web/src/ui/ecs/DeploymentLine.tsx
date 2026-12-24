/** What a deployment has done so far, in one quiet line: its tasks, those that failed, and when it began. */

import type { EcsDeployment } from "../../api/ecs";

export function DeploymentLine({ deployment, ago }: { deployment: EcsDeployment; ago: string }) {
  const { running, desired, failed } = deployment;
  const tasks = desired || running ? `${running} of ${desired} running` : "";
  return (
    <p class="tw:mt-1 tw:mb-0 tw:text-muted tw:text-[.78rem]">
      {[tasks, ago ? `began ${ago}` : ""].filter(Boolean).join(" · ")}
      {failed ? <span class="tw:text-bad tw:font-medium">{` · ${failed} failed to stay up`}</span> : null}
    </p>
  );
}
