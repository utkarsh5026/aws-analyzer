/**
 * The bar along the top: the name, the tabs, the commands running (each with its progress and a Stop), the search
 * (Ctrl K), the theme switch, the colour scheme and what the server reads.
 */

import { Square } from "lucide-preact";
import { VERSION } from "../api/client";
import type { Catalog } from "../api/types";
import { runningJobs, stopJob, type TrackedJob } from "../jobs";
import { FIRST_TAB, tabOf } from "../lib/pages";
import { progressText } from "../lib/progress";
import { isPage, parseRoute, type Route } from "../lib/route";
import { SCHEMES } from "../lib/scheme";
import { THEME_CHOICES, type ThemeChoice } from "../lib/theme";
import { catalog, chooseScheme, chooseTheme, closeTabAt, finderOpen, scheme, tabs, themeChoice } from "../state";
import { Icon } from "./Icon";

const NAMING_ARGUMENTS = ["name", "bucket", "table", "uri", "kb"];
const MAIN_PAGES = new Set([
  "function_info",
  "bucket_info",
  "table_info",
  "state_machine",
  "api_info",
  "queue_info",
  "topic_info",
  "rule_info",
  "ls",
  "browse",
]);
const PAGE_LABELS: Record<string, (serviceTitle: string) => string> = {
  "s3/browse": (serviceTitle) => `${serviceTitle} · buckets`,
  "lambda_functions/list": (serviceTitle) => `${serviceTitle} · functions`,
};
const THEME_WORDS: Record<ThemeChoice, string> = { light: "Light", dark: "Dark", auto: "Auto" };

interface TabFace {
  label: string;
  about: string;
  icon: string | null;
}

function shortName(value: string): string {
  const parts = value.replace(/\/$/, "").split("/");
  return value.startsWith("s3://") && parts.length > 3 ? `…/${parts.at(-1)}/` : value;
}

/** 'orders-etl' on a function's main page, 'orders-etl · errors' on another of its commands, else the command. */
function pageLabel(route: Route): string {
  const tab = tabOf(route.args);
  const name = shortName(route.name);
  return tab.key === FIRST_TAB ? name : `${name} · ${tab.label.toLowerCase()}`;
}

function tabLabel(route: Route, serviceTitle: string): string {
  if (isPage(route)) return pageLabel(route);
  const naming = NAMING_ARGUMENTS.map((name) => route.args[name]).find(Boolean);
  if (!naming)
    return PAGE_LABELS[`${route.service}/${route.command}`]?.(serviceTitle) ?? (route.command || serviceTitle);
  const name = shortName(naming);
  return MAIN_PAGES.has(route.command) ? name : `${name} · ${route.command}`;
}

function aboutText(route: Route, serviceTitle: string): string {
  if (isPage(route)) return `${serviceTitle} · ${route.command.slice(1)} ${route.name}`;
  return route.command ? `${serviceTitle} · ${route.command}()` : serviceTitle;
}

/** What a tab shows for its address: what it's about (a function's name, a bucket...) or the page's name. */
function tabFace(target: string, loaded: Catalog | null): TabFace {
  const route = parseRoute(target);
  const service = loaded?.services.find((each) => each.key === route.service);
  if (!service) return { label: route.service ? route.service : "Home", about: "", icon: null };
  const label = tabLabel(route, service.title);
  const about = aboutText(route, service.title);
  return { label, about, icon: service.icon };
}

function HomeMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M2 6.5 7 2.5l5 4V12H2Z" />
    </svg>
  );
}

function TabStrip() {
  const { hashes, active } = tabs.value;
  const loaded = catalog.value;
  return (
    <div class="aa-tabs" role="tablist" aria-label="Open tabs">
      {hashes.map((target, index) => {
        const face = tabFace(target, loaded);
        const isOn = index === active;
        return (
          <div key={target} class={`aa-tab${isOn ? " aa-on" : ""}`} title={face.about || undefined}>
            <a role="tab" aria-selected={isOn} href={target} class="aa-tab-link">
              {face.icon ? <img src={`static/icons/${face.icon}.svg`} alt="" width={16} height={16} /> : <HomeMark />}
              <span>{index === 0 ? "Home" : face.label}</span>
            </a>
            {index === 0 ? null : (
              <button
                type="button"
                class="aa-tab-close"
                aria-label={`Close ${face.label}`}
                onClick={() => closeTabAt(index)}
              >
                ×
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SchemeMenu() {
  return (
    <label class="aa-scheme" title="Colours">
      <span class="aa-scheme-dot" aria-hidden="true" />
      <select
        aria-label="Colours"
        value={scheme.value}
        onChange={(event) => chooseScheme((event.target as HTMLSelectElement).value)}
      >
        {SCHEMES.map((choice) => (
          <option key={choice.key} value={choice.key} title={choice.about}>
            {choice.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ThemeSwitch() {
  return (
    <fieldset class="aa-seg" aria-label="Theme">
      {THEME_CHOICES.map((choice) => (
        <button
          key={choice}
          type="button"
          class={themeChoice.value === choice ? "aa-on" : ""}
          aria-pressed={themeChoice.value === choice}
          onClick={() => chooseTheme(choice)}
        >
          {THEME_WORDS[choice]}
        </button>
      ))}
    </fieldset>
  );
}

function whereText(): string {
  if (!catalog.value) return "";
  const { region, profile } = catalog.value;
  return `Region: ${region || "boto3's default"}${profile ? ` · profile ${profile}` : ""} · read-only`;
}

function RunningJob({ job }: { job: TrackedJob }) {
  const service = catalog.value?.services.find((each) => each.key === job.service);
  return (
    <li class="aa-job">
      <a href={job.target} class="aa-job-call" title={`Open ${job.call}`}>
        {service ? <img src={`static/icons/${service.icon}.svg`} alt="" width={16} height={16} /> : null}
        <code>{job.call}</code>
      </a>
      <span class="aa-job-progress">{job.progress ? progressText(job.progress) : "Starting…"}</span>
      <button
        type="button"
        class="aa-ghost"
        disabled={job.stopping}
        onClick={() => stopJob(job.id)}
        aria-label={`Stop ${job.call}`}
      >
        {job.stopping ? (
          "Stopping…"
        ) : (
          <>
            <Icon of={Square} />
            Stop
          </>
        )}
      </button>
    </li>
  );
}

/** The commands still running, wherever they were started: a count in the bar that opens to the list. */
function RunningJobs() {
  const running = runningJobs();
  if (!running.length) return null;
  return (
    <details class="aa-jobs">
      <summary title="Commands still running">
        <span class="aa-spin" aria-hidden="true" />
        {`${running.length} running`}
      </summary>
      <ul class="aa-jobs-list">
        {running.map((job) => (
          <RunningJob key={job.id} job={job} />
        ))}
      </ul>
    </details>
  );
}

export function Bar() {
  const openFinder = () => {
    if (catalog.value) finderOpen.value = true;
  };
  return (
    <header class="aa-bar">
      <a class="aa-brand" href="#/" title={`aws-analyzer ${VERSION}`}>
        <span class="aa-mark" aria-hidden="true" />
        aws-analyzer <span class="aa-ver">{VERSION}</span>
      </a>
      <TabStrip />
      <RunningJobs />
      <button class="aa-find" type="button" id="find" aria-keyshortcuts="Control+K Meta+K" onClick={openFinder}>
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>
      <SchemeMenu />
      <ThemeSwitch />
      <span class="aa-where" id="where">
        {whereText()}
      </span>
    </header>
  );
}
