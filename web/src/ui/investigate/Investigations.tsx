/**
 * Investigate, on any page about one thing: wrap the page in `<Investigations service name>` and its verdict
 * (overview/Parts' VerdictPanel) gets a button that has the agent look into everything the page shows wrong, or look
 * deeper when nothing is, and each of its fixes gets one for that problem alone. What the agent finds is drawn right
 * under the verdict as it works (CasePanel, loaded with import() the first time), and stays there from tab to tab: whole
 * on the tab it was asked from, one line on the others. A page that isn't wrapped has none of it.
 */

import { ArrowRight, Check, LoaderCircle, ScanSearch } from "lucide-preact";
import { type ComponentChildren, type ComponentType, createContext } from "preact";
import { useCallback, useContext, useEffect, useMemo, useState } from "preact/hooks";
import { putSession, sessions } from "../../agentSessions";
import { type AgentCase, type SessionLine, startInvestigation } from "../../api/agent";
import { AGENT_PAGE } from "../../lib/agent";
import { isUnderWay, underTitle } from "../../lib/agentSessions";
import { caseAbout, earlierOnes, type Issue, investigationsOf, topLabel } from "../../lib/investigate";
import { catalog } from "../../state";
import { Icon } from "../Icon";
import { LOADING, OV_PANEL, QUIET, SPIN } from "../look";
import { SmallTrouble } from "../nim/Said";

const ONE = [
  "aa-iv-one tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1 tw:px-2.5 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-surface tw:text-ink tw:[&:is(html_*)]:[font:500_.8rem_var(--sans)] tw:whitespace-nowrap tw:cursor-pointer",
  "tw:hover:border-accent tw:disabled:opacity-60 tw:disabled:cursor-default tw:[&_svg]:text-accent-deep",
].join(" ");
const TOP = [
  "aa-iv-top tw:inline-flex tw:items-center tw:gap-1.5 tw:py-1.5 tw:px-3 tw:rounded-lg tw:border tw:border-line-2",
  "tw:bg-surface tw:text-ink tw:[&:is(html_*)]:[font:500_.84rem_var(--sans)] tw:whitespace-nowrap tw:cursor-pointer",
  "tw:motion-safe:[transition:border-color_.15s,background-color_.15s,translate_.15s] tw:hover:border-accent",
  "tw:motion-safe:hover:-translate-y-px tw:disabled:opacity-70 tw:disabled:cursor-default",
  "tw:[&.aa-primary]:bg-accent tw:[&.aa-primary]:border-accent tw:[&.aa-primary]:text-surface",
  "tw:[&.aa-primary:hover:not(:disabled)]:bg-accent-deep",
].join(" ");
const EXPLAINED = [
  "aa-iv-explained tw:flex tw:items-center tw:gap-1.5 tw:m-0 tw:pb-3 tw:pl-[52px] tw:pr-3.5 tw:text-[.84rem]",
  "tw:text-ok",
].join(" ");
const LINE = `aa-iv-line ${OV_PANEL} tw:flex tw:items-center tw:gap-3 tw:py-2.5! tw:text-[.88rem]`;
const SPINNING = "tw:motion-safe:[&_svg]:[animation:spin_.8s_linear_infinite]";

export interface PanelProps {
  session: string;
  earlier: SessionLine[];
  onPick: (session: string) => void;
  onFold: () => void;
  onCase: (found: AgentCase | null) => void;
}

interface Investigating {
  /** Has the agent look into the page's problems, the `clicked` one of them (from 1) or all (0). */
  investigate: (issues: Issue[], clicked: number, verdict?: string) => void;
  /** Whether this problem is being looked into, or with none given whether anything is. */
  isWorkingOn: (text?: string) => boolean;
  isExplained: (text: string) => boolean;
  slot: ComponentChildren;
}

const InvestigateContext = createContext<Investigating | null>(null);

/** The investigation under a verdict, folded to a line on the tabs it wasn't asked from. */
function Folded({ line, onOpen }: { line: SessionLine; onOpen: () => void }) {
  const isWorking = isUnderWay(line);
  return (
    <section class={LINE} aria-label="Investigation">
      {isWorking ? <span class={SPIN} aria-hidden="true" /> : <Icon of={ScanSearch} />}
      <span class="tw:min-w-0 tw:truncate">
        <span class="tw:font-medium">{line.title}</span>
        <span class="tw:text-muted">{` · ${underTitle(line)}`}</span>
      </span>
      <button type="button" class={`${ONE} tw:ml-auto`} onClick={onOpen}>
        {isWorking ? "Watch it" : "See what it found"}
      </button>
    </section>
  );
}

/** The panel's component, loaded the first time one is shown, so the app's first load carries none of it. */
function usePanel(isShown: boolean): ComponentType<PanelProps> | null {
  const [panel, setPanel] = useState<ComponentType<PanelProps> | null>(null);
  useEffect(() => {
    if (isShown) import("./CasePanel").then((module) => setPanel(() => module.CasePanel));
  }, [isShown]);
  return panel;
}

interface InvestigationsProps {
  service: string;
  name: string;
  /** The tab shown: an investigation is whole on the one it was asked from. */
  tab: string;
  /** The page itself, when its name doesn't find it: its kind, its address (`#/...`) and what it's called. */
  page?: { kind: string; address: string; title: string };
  children: ComponentChildren;
}

/** Part of an investigated page with no button of its own: what's in it has a page where it can be investigated. */
export function WithoutInvestigate({ children }: { children: ComponentChildren }) {
  return <InvestigateContext.Provider value={null}>{children}</InvestigateContext.Provider>;
}

export function Investigations({ service, name, tab, page, children }: InvestigationsProps) {
  const about = caseAbout(service, name);
  const own = investigationsOf(sessions.value ?? [], about);
  const [chosen, setChosen] = useState("");
  const [openOn, setOpenOn] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [isStarting, setStarting] = useState(false);
  const [problem, setProblem] = useState("");
  const [found, setFound] = useState<AgentCase | null>(null);
  const shown = own.find((line) => line.id === chosen) ?? own[0];
  const isOpen = shown !== undefined && openOn === tab;
  const Panel = usePanel(isOpen);
  const isWorking = isStarting || (shown !== undefined && isUnderWay(shown));

  const pick = useCallback((session: string) => {
    setChosen(session);
    setAsked(null);
    setFound(null);
  }, []);

  const investigate = (issues: Issue[], clicked: number, verdict = "") => {
    setStarting(true);
    setProblem("");
    const region = catalog.value?.region ?? "";
    const place = page ? { page: page.kind, address: page.address.replace(/^#\//, ""), title: page.title } : {};
    startInvestigation({ service, name, region, verdict, issues, clicked, about, ...place })
      .then(({ session }) => {
        putSession(session);
        pick(session.id);
        setAsked(issues[clicked - 1]?.text ?? null);
        setOpenOn(tab);
      })
      .catch((error: Error) => setProblem(error.message))
      .finally(() => setStarting(false));
  };

  const slot = (
    <>
      {problem ? (
        <div class="aa-iv-problem">
          <SmallTrouble class={QUIET}>{`The agent couldn't start: ${problem}`}</SmallTrouble>
          <a href={`#/${AGENT_PAGE}`} class="tw:inline-flex tw:items-center tw:gap-1 tw:mt-1 tw:text-[.86rem]">
            Set up its model on the Agent page
            <Icon of={ArrowRight} size={13} />
          </a>
        </div>
      ) : null}
      {shown && !isOpen ? <Folded line={shown} onOpen={() => setOpenOn(tab)} /> : null}
      {shown && isOpen && !Panel ? <p class={LOADING}>Opening the investigation…</p> : null}
      {shown && isOpen && Panel ? (
        <Panel
          session={shown.id}
          earlier={earlierOnes(own, shown.id)}
          onPick={pick}
          onFold={() => setOpenOn("")}
          onCase={setFound}
        />
      ) : null}
    </>
  );
  const explained = useMemo(() => new Set(found?.explained ?? []), [found]);
  const value: Investigating = {
    investigate,
    isWorkingOn: (text) => isWorking && (text === undefined || text === asked),
    isExplained: (text) => explained.has(text),
    slot,
  };
  return <InvestigateContext.Provider value={value}>{children}</InvestigateContext.Provider>;
}

/** The verdict's button: everything the page shows wrong, together. Nothing on a page that isn't wrapped. */
export function InvestigateAll({ issues, verdict }: { issues: Issue[]; verdict: string }) {
  const page = useContext(InvestigateContext);
  if (!page) return null;
  const label = topLabel(issues);
  const isWorking = page.isWorkingOn();
  const isPrimary = label === "Investigate";
  return (
    <button
      type="button"
      class={`${TOP}${isPrimary ? " aa-primary" : ""}${isWorking ? ` ${SPINNING}` : ""}`}
      disabled={isWorking}
      title="The agent reads what's behind this page in AWS and works out the cause. It changes nothing."
      onClick={() => page.investigate(issues, 0, verdict)}
    >
      <Icon of={isWorking ? LoaderCircle : ScanSearch} />
      {isWorking ? "Investigating…" : label}
    </button>
  );
}

/** One problem's button. `clicked` is its number in `issues`, from 1. */
export function InvestigateOne({ issues, clicked }: { issues: Issue[]; clicked: number }) {
  const page = useContext(InvestigateContext);
  const issue = issues[clicked - 1];
  if (!(page && issue)) return null;
  const isWorking = page.isWorkingOn(issue.text);
  return (
    <button
      type="button"
      class={`${ONE}${isWorking ? ` ${SPINNING}` : ""}`}
      disabled={isWorking}
      title="Has the agent find what's behind this problem. It changes nothing."
      onClick={() => page.investigate(issues, clicked)}
    >
      <Icon of={isWorking ? LoaderCircle : ScanSearch} />
      {isWorking ? "Investigating…" : "Investigate"}
    </button>
  );
}

/** Said under a problem that the investigation shown explains. */
export function ExplainedAbove({ text }: { text: string }) {
  const page = useContext(InvestigateContext);
  if (!page?.isExplained(text)) return null;
  return (
    <p class={EXPLAINED}>
      <Icon of={Check} size={14} />
      The investigation above explains this
    </p>
  );
}

/** Whether the page around has Investigate, so its verdict fills that button rather than its first link. */
export function useCanInvestigate(): boolean {
  return useContext(InvestigateContext) !== null;
}

/** Where what the agent finds is drawn: right under the verdict. */
export function InvestigationSlot() {
  return <>{useContext(InvestigateContext)?.slot}</>;
}
