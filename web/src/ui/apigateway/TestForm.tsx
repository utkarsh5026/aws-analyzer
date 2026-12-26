/**
 * What a test call is made of: the routes to pick from (the ones that can change data marked as checked only), the
 * values the picked one's path needs, its query, its sign-in, whether to call it as a web page would, how many times,
 * and Send. Nim reads a pasted token in the page and says when it has expired, before a call is wasted on it.
 */

import { Send } from "lucide-preact";
import { useId } from "preact/hooks";
import type { TestPage, TestRoute } from "../../api/apiChecks";
import { draftUrl, missingWords, type TestDraft, tokenWords } from "../../lib/apiChecks";
import type { Mood } from "../../lib/nim";
import { Icon } from "../Icon";
import { type JobChecking, TryAnyway } from "../JobCheck";
import { QUIET, SEG } from "../look";
import { BUTTON } from "../overview/Parts";
import { NimNote } from "./NimNote";
import { MONO, PANEL, PANEL_HEAD } from "./TabParts";

const MANY_TIMES = 10;
const EXAMPLE_ORIGIN = "https://app.example.com";
const ROUTE = [
  "aa-test-route tw:grid tw:grid-cols-[62px_minmax(0,1fr)_auto] tw:items-center tw:gap-2 tw:w-full tw:py-1.5 tw:px-2.5",
  "tw:border tw:border-transparent tw:rounded-lg tw:bg-transparent tw:text-ink tw:text-left tw:cursor-pointer",
  "tw:hover:bg-paper tw:aria-pressed:border-accent tw:aria-pressed:bg-accent-soft",
].join(" ");
const FIELD = "aa-test-field tw:flex tw:flex-col tw:gap-1 tw:text-[.8rem] tw:text-muted";
const INPUT = [
  "tw:h-8.5 tw:px-2.5 tw:border tw:border-line-2 tw:rounded-lg tw:bg-paper tw:text-ink tw:min-w-0",
  "tw:[font:.82rem_var(--mono)] tw:focus-visible:[outline:2px_solid_var(--focus)] tw:placeholder:text-muted",
].join(" ");
const TOKEN_MOODS: Record<string, Mood> = { warn: "worried", ok: "", "": "thinking" };

interface FormProps {
  page: TestPage;
  route: TestRoute;
  draft: TestDraft;
  sending: boolean;
  checking: JobChecking;
  onPick: (key: string) => void;
  onChange: (changed: Partial<TestDraft>) => void;
  onSend: () => void;
}

function RouteList({ routes, picked, onPick }: { routes: TestRoute[]; picked: string; onPick: (key: string) => void }) {
  return (
    <ul class="tw:m-0 tw:mb-3 tw:p-0 tw:list-none tw:max-h-72 tw:overflow-y-auto tw:[scrollbar-width:thin]">
      {routes.map((route) => (
        <li key={route.key}>
          <button type="button" class={ROUTE} aria-pressed={route.key === picked} onClick={() => onPick(route.key)}>
            <b class={`${MONO} ${route.sends ? "tw:text-accent-deep" : "tw:text-muted"}`}>{route.method}</b>
            <span class={`${MONO} tw:truncate`} title={route.key}>
              {route.path}
            </span>
            {route.sends ? null : <small class="tw:text-muted">checked only</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Field(props: {
  label: string;
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  isSecret?: boolean;
}) {
  const { label, value, onInput, placeholder = "", isSecret = false } = props;
  const id = useId();
  const typed = {
    id,
    class: INPUT,
    autocomplete: "off",
    spellcheck: false,
    value,
    placeholder,
    onInput: (event: { currentTarget: HTMLInputElement }) => onInput(event.currentTarget.value),
  };
  return (
    <label class={FIELD} for={id}>
      {label}
      {isSecret ? <input {...typed} type="password" /> : <input {...typed} type="text" />}
    </label>
  );
}

function SignIn({ route, draft, onChange }: Pick<FormProps, "route" | "draft" | "onChange">) {
  const said = tokenWords(draft.token, Date.now());
  if (route.is_signed) return <p class={`${QUIET} tw:m-0`}>Signed with the AWS credentials this page runs on.</p>;
  if (!route.needs_token && !route.needs_key) return <p class={`${QUIET} tw:m-0`}>Anyone may call it: no sign-in.</p>;
  return (
    <>
      {route.needs_token ? (
        <Field
          label={`Token (${route.guard}, ${route.token_place})`}
          value={draft.token}
          isSecret
          placeholder="Paste one, or leave empty to see it refused"
          onInput={(token) => onChange({ token })}
        />
      ) : null}
      {route.needs_key ? (
        <Field label="API key" value={draft.apiKey} isSecret onInput={(apiKey) => onChange({ apiKey })} />
      ) : null}
      {said.words && route.needs_token ? <NimNote mood={TOKEN_MOODS[said.tone] ?? ""}>{said.words}</NimNote> : null}
      <p class={`${QUIET} tw:m-0`}>It stays in this page, and is never saved or logged.</p>
    </>
  );
}

function BrowserCall({ draft, onChange }: Pick<FormProps, "draft" | "onChange">) {
  const isOn = Boolean(draft.origin);
  return (
    <>
      <label class="tw:flex tw:items-center tw:gap-2 tw:text-[.84rem]">
        <input type="checkbox" checked={isOn} onChange={() => onChange({ origin: isOn ? "" : EXAMPLE_ORIGIN })} />
        Call it as a web page would (checks CORS)
      </label>
      {isOn ? (
        <Field label="The page's address" value={draft.origin} onInput={(origin) => onChange({ origin })} />
      ) : null}
    </>
  );
}

function Times({ draft, onChange }: Pick<FormProps, "draft" | "onChange">) {
  return (
    <fieldset class={`${SEG} tw:self-start`} aria-label="How many times">
      {[1, MANY_TIMES].map((times) => (
        <button
          key={times}
          type="button"
          class={draft.times === times ? "aa-on" : ""}
          aria-pressed={draft.times === times}
          onClick={() => onChange({ times })}
        >
          {times === 1 ? "Once" : `${times} times`}
        </button>
      ))}
    </fieldset>
  );
}

function Fill(props: FormProps) {
  const { route, draft, sending, checking, onChange, onSend } = props;
  const missing = missingWords(route, draft);
  const isStopped = checking.isBlocked || checking.isChecking;
  const count = draft.times > 1 ? ` ${draft.times} times` : "";
  return (
    <form
      class="tw:flex tw:flex-col tw:gap-3 tw:pt-3.5 tw:border-t tw:border-line"
      onSubmit={(event) => {
        event.preventDefault();
        if (!missing && !sending && !isStopped) onSend();
      }}
    >
      {route.params.map((name) => (
        <Field
          key={name}
          label={`{${name}} in the path`}
          value={draft.params[name] ?? ""}
          onInput={(value) => onChange({ params: { ...draft.params, [name]: value } })}
        />
      ))}
      <Field
        label="Query (optional)"
        value={draft.query}
        placeholder="limit=10"
        onInput={(query) => onChange({ query })}
      />
      <SignIn route={route} draft={draft} onChange={onChange} />
      <BrowserCall draft={draft} onChange={onChange} />
      <Times draft={draft} onChange={onChange} />
      <p class={`${MONO} tw:m-0 tw:text-muted tw:wrap-anywhere`}>{draftUrl(route, draft)}</p>
      <div class="tw:flex tw:items-center tw:gap-3">
        <button
          type="submit"
          class={`${BUTTON} aa-primary aa-test-send tw:cursor-pointer tw:disabled:opacity-50 tw:disabled:cursor-default`}
          disabled={Boolean(missing) || sending || isStopped}
        >
          <Icon of={Send} size={14} />
          {sending ? "Sending…" : `Send ${route.method}${count}`}
        </button>
        {checking.isBlocked && !missing && !sending ? <TryAnyway onClick={onSend} /> : null}
        <span class={QUIET}>{missing || "Really calls your API, so its backend runs."}</span>
      </div>
    </form>
  );
}

export function TestForm(props: FormProps) {
  const { page, route, onPick } = props;
  return (
    <section class={`${PANEL} aa-test-form`} aria-label="What to call">
      <div class={PANEL_HEAD}>
        <h2>What to call</h2>
        <span>{`on ${page.api.stage || "no stage"}`}</span>
      </div>
      <RouteList routes={page.routes} picked={route.key} onPick={onPick} />
      {route.sends ? <Fill {...props} /> : <p class={`${QUIET} tw:m-0`}>{route.cant}</p>}
    </section>
  );
}
