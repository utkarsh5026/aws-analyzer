/**
 * What stands in place of every page while the server isn't signed in to AWS (server/sign_in.py): what's wrong, the
 * command that fixes it and the profiles on this machine to read with instead. The page the address names opens once
 * one works.
 */

import { ChevronRight, RotateCw } from "lucide-preact";
import { useState } from "preact/hooks";
import { api } from "../api/client";
import type { AwsProfile, SignIn } from "../api/types";
import { profileWords } from "../lib/signIn";
import { catalog, signIn } from "../state";
import { CodeCard } from "./CodeCard";
import { Icon } from "./Icon";
import { B_FOLD, QUIET, RUN, SPIN, STATUS } from "./look";
import { LiveNim } from "./nim/LiveNim";
import { SmallTrouble } from "./nim/Said";

const NIM_SIZE = 88;
const DEMO = 'uvx "aws-analyzer[demo]" demo';

const GATE = "aa-sign-in tw:max-w-[35rem] tw:mx-auto tw:pt-[6vh] tw:flex tw:flex-col tw:gap-4";
const HEAD = "tw:flex tw:flex-col tw:items-center tw:gap-2 tw:text-center";
const LIST = [
  "aa-sign-in-profiles tw:list-none tw:m-0 tw:p-0 tw:max-h-[19rem] tw:overflow-y-auto tw:border tw:border-line",
  "tw:rounded-xl tw:bg-surface tw:[&_li+li]:border-t tw:[&_li+li]:border-t-line",
].join(" ");
const PROFILE = [
  "tw:w-full tw:flex tw:items-center tw:gap-3 tw:py-2.5 tw:px-4 tw:border-0 tw:[background:none] tw:text-ink",
  "tw:text-left tw:cursor-pointer tw:[font:inherit] tw:hover:bg-paper-2 tw:disabled:cursor-default",
  "tw:disabled:opacity-60",
].join(" ");

interface ProfilesProps {
  profiles: AwsProfile[];
  trying: string;
  onPick: (name: string) => void;
}

function Profiles({ profiles, trying, onPick }: ProfilesProps) {
  return (
    <ul class={LIST} aria-label="AWS profiles on this machine">
      {profiles.map((profile) => (
        <li key={profile.name}>
          <button type="button" class={PROFILE} disabled={Boolean(trying)} onClick={() => onPick(profile.name)}>
            <span class="tw:min-w-0 tw:flex-1">
              <span class="tw:block tw:font-semibold tw:[overflow-wrap:anywhere]">{profile.name}</span>
              <span class="tw:block tw:text-muted tw:text-[.82rem]">{profileWords(profile)}</span>
            </span>
            {trying === profile.name ? <span class={SPIN} /> : <Icon of={ChevronRight} />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Puts what the server says now where every page reads it; a profile can bring its own region. */
function keepAnswer(found: SignIn) {
  if (catalog.value) {
    const profile = found.state === "ok" || found.state === "unchecked" ? found.profile : catalog.value.profile;
    catalog.value = { ...catalog.value, region: found.region, profile };
  }
  signIn.value = found;
}

const TRY_AGAIN = "try again";

export function SignInGate({ found }: { found: SignIn }) {
  const [trying, setTrying] = useState("");
  const [picked, setPicked] = useState("");
  const [problem, setProblem] = useState("");

  const ask = async (name: string, busy: string) => {
    setTrying(busy);
    setProblem("");
    try {
      const answer = await api<SignIn>("api/sign-in", name ? { profile: name } : undefined);
      setPicked(name);
      keepAnswer(answer);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
    setTrying("");
  };

  const others = found.profiles.filter((profile) => profile.name !== picked);
  const isPicking = found.state === "missing" && others.length > 0;
  return (
    <section class={GATE} aria-live="polite">
      <div class={HEAD}>
        <LiveNim mood={isPicking ? "asking" : "locked"} size={NIM_SIZE} />
        <h1 class="tw:text-[1.6rem] tw:m-0">{found.headline}</h1>
        {picked ? <p class={`${QUIET} tw:m-0`}>{`The profile ${picked}`}</p> : null}
        <p class="tw:text-muted tw:m-0">{found.words}</p>
      </div>
      {found.steps.map((step) => (
        <CodeCard key={step} code={step} language="shell" />
      ))}
      {found.restart || isPicking ? null : (
        <button
          type="button"
          class={`${RUN} tw:self-center tw:[font-family:inherit]`}
          disabled={Boolean(trying)}
          onClick={() => ask(picked, TRY_AGAIN)}
        >
          <Icon of={RotateCw} />
          {trying === TRY_AGAIN ? "Checking…" : "Try again"}
        </button>
      )}
      {problem ? <SmallTrouble class={STATUS}>{problem}</SmallTrouble> : null}
      {others.length ? (
        <div>
          {isPicking ? null : <h2 class="tw:text-[.95rem] tw:mt-2 tw:mb-2">Or read with another profile</h2>}
          <Profiles profiles={others} trying={trying} onPick={(name) => ask(name, name)} />
        </div>
      ) : null}
      <details class={B_FOLD}>
        <summary>No AWS account at hand?</summary>
        <p class="tw:mt-0">Try the page on a made-up one. Nothing reaches AWS or costs anything.</p>
        <CodeCard code={DEMO} language="shell" />
      </details>
      {found.error && !isPicking ? (
        <details class={B_FOLD}>
          <summary>The full error</summary>
          <p class="tw:m-0 tw:[overflow-wrap:anywhere]">{found.error}</p>
        </details>
      ) : null}
    </section>
  );
}
