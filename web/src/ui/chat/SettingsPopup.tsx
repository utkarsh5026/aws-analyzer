/** What every question is sent with, behind one button in the question box that says how many settings are in use. */

import { SlidersHorizontal } from "lucide-preact";
import type { ChatSettings } from "../../api/chat";
import { fieldsInUse, type SettingValues } from "../../lib/settings";
import { Icon } from "../Icon";
import { GHOST } from "../look";
import { BOX_BUTTON, Popup } from "./Popup";
import { Settings } from "./Settings";

const BOX = ["aa-chat-settings-pop tw:right-0 tw:flex tw:flex-col tw:w-[min(380px,100%)]", "tw:overflow-hidden"].join(
  " ",
);
const ABOVE = "tw:bottom-[calc(100%_+_8px)] tw:max-h-[min(460px,56vh)]";
/** Under the box of an empty chat, which sits about 480px down: no taller than what's left of the window. */
const BELOW = "tw:top-[calc(100%_+_8px)] tw:max-h-[max(260px,min(460px,calc(100vh_-_500px)))]";
const HEAD = [
  "tw:flex tw:items-center tw:justify-between tw:py-2.5 tw:pl-4 tw:pr-2.5 tw:border-b tw:border-line",
  "tw:[&_h2]:m-0 tw:[&_h2]:text-[.92rem] tw:[&_h2]:font-semibold",
].join(" ");

export interface SettingsPopupProps {
  offered: ChatSettings | null;
  values: SettingValues;
  problem: string;
  busy: boolean;
  onChange: (values: SettingValues) => void;
  onReset: () => void;
}

export function SettingsPopup(props: SettingsPopupProps & { opensUp: boolean }) {
  const { offered, values, problem, busy, onChange, onReset, opensUp } = props;
  const count = offered ? fieldsInUse(offered.fields, values).length : 0;
  return (
    <Popup
      label={count ? `Settings, ${count} in use` : "Settings"}
      hint="What every question is sent with"
      title="Settings"
      isLoose
      buttonClass={`aa-chat-settings-button ${BOX_BUTTON}`}
      boxClass={`${BOX} ${opensUp ? ABOVE : BELOW}`}
      face={
        <>
          <Icon of={SlidersHorizontal} alone size={15} />
          {count || null}
        </>
      }
    >
      {() => (
        <>
          <div class={HEAD}>
            <h2>Settings</h2>
            <button class={GHOST} type="button" disabled={busy || !offered} onClick={onReset}>
              Reset
            </button>
          </div>
          <div class="tw:min-h-0 tw:overflow-y-auto tw:[overscroll-behavior:contain]">
            {offered ? (
              <Settings fields={offered.fields} values={values} busy={busy} onChange={onChange} />
            ) : (
              <p class="tw:m-0 tw:p-4 tw:text-muted">
                {problem ? `Couldn't read the settings: ${problem}` : "Reading the settings…"}
              </p>
            )}
          </div>
        </>
      )}
    </Popup>
  );
}
