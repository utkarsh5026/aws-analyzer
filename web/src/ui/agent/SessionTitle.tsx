/**
 * The open session's title, which a click on its pencil edits in place: Enter keeps the new one, Esc or leaving the box
 * the old.
 */

import { Pencil } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { putSession } from "../../agentSessions";
import { renameSession } from "../../api/agent";
import { Icon } from "../Icon";

const BOX = [
  "aa-as-rename tw:flex-1 tw:min-w-0 tw:h-8 tw:px-2 tw:border tw:border-line-2 tw:rounded-md tw:bg-page tw:text-ink",
  "tw:font-semibold tw:[&:is(html_*)]:[font-size:1rem]",
].join(" ");
const EDIT = [
  "tw:inline-flex tw:p-1 tw:border-0 tw:[background:none] tw:text-muted tw:cursor-pointer tw:hover:text-accent",
].join(" ");

export function SessionTitle({ id, title }: { id: string; title: string }) {
  const [typed, setTyped] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const isEditing = typed !== null;
  useEffect(() => {
    if (isEditing) box.current?.select();
  }, [isEditing]);
  useEffect(() => setTyped(null), [id]);

  const save = async (event: Event) => {
    event.preventDefault();
    const wanted = (typed ?? "").trim();
    setTyped(null);
    if (!wanted || wanted === title) return;
    try {
      putSession((await renameSession(id, wanted)).session);
    } catch {
      setTyped(wanted);
    }
  };

  if (isEditing) {
    return (
      <form class="tw:flex tw:flex-1 tw:min-w-0" onSubmit={save}>
        <input
          ref={box}
          class={BOX}
          aria-label="The session's title"
          value={typed}
          onInput={(event) => setTyped(event.currentTarget.value)}
          onBlur={() => setTyped(null)}
          onKeyDown={(event) => (event.key === "Escape" ? setTyped(null) : undefined)}
        />
      </form>
    );
  }
  return (
    <span class="tw:flex tw:items-center tw:gap-1 tw:min-w-0">
      <h1 class="aa-as-title tw:m-0 tw:truncate tw:text-[1rem] tw:font-semibold" title={title}>
        {title}
      </h1>
      <button
        type="button"
        class={EDIT}
        aria-label="Rename this session"
        title="Rename"
        onClick={() => setTyped(title)}
      >
        <Icon of={Pencil} alone size={13} />
      </button>
    </span>
  );
}
