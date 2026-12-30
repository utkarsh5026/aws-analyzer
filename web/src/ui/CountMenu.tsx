/** A menu that narrows a list by the values it holds, each with how many it keeps, the one for none first. */

import { plainOption } from "../lib/menu";
import { OptionMenu } from "./OptionMenu";

interface CountMenuProps {
  label: string;
  value: string;
  options: { value: string; count: number }[];
  onPick: (value: string) => void;
  /** What picking none means. */
  none?: string;
}

/** Nothing when there's only one value to pick and none is picked. */
export function CountMenu({ label, value, options, onPick, none = "any" }: CountMenuProps) {
  if (options.length < 2 && !value) return null;
  const counted = options.map((each) => ({
    ...plainOption(each.value, each.value, each.count.toLocaleString("en-US")),
    isName: true,
  }));
  return (
    <OptionMenu
      label={label}
      prefix={label}
      value={value}
      groups={[
        { title: "", options: [plainOption("", none)] },
        { title: "", options: counted },
      ]}
      onPick={onPick}
    />
  );
}
