/**
 * A model company's logo, from react-icons (Simple Icons' brand marks, Font Awesome's Amazon, Remix's OpenAI and
 * Zhipu), drawn in the text's colour on a small tile; a company with no logo there gets its first letter. Imported
 * only by the models page, which loads with import(), so the page's first load carries none of it.
 */

import type { IconType } from "react-icons";
import { FaAmazon } from "react-icons/fa";
import { RiOpenaiFill, RiZhipuAiFill } from "react-icons/ri";
import {
  SiAnthropic,
  SiDeepseek,
  SiGoogle,
  SiMeta,
  SiMinimax,
  SiMistralai,
  SiMoonshotai,
  SiNvidia,
  SiQwen,
} from "react-icons/si";
import { logoOf, monogram } from "../../lib/models";

const LOGOS: Record<string, IconType> = {
  anthropic: SiAnthropic,
  amazon: FaAmazon,
  meta: SiMeta,
  mistral: SiMistralai,
  deepseek: SiDeepseek,
  qwen: SiQwen,
  minimax: SiMinimax,
  moonshot: SiMoonshotai,
  nvidia: SiNvidia,
  google: SiGoogle,
  openai: RiOpenaiFill,
  zhipu: RiZhipuAiFill,
};

const TILE = [
  "aa-ml-logo tw:flex-none tw:grid tw:place-items-center tw:w-8 tw:h-8 tw:rounded-lg tw:border",
  "tw:border-line-2 tw:bg-paper-2 tw:text-ink tw:font-semibold tw:text-[.95rem]",
].join(" ");
const LOGO_SIZE = 17;

/** The company's logo on a tile, hidden from screen readers since its name is beside it. */
export function ProviderLogo({ provider }: { provider: string }) {
  const Logo = LOGOS[logoOf(provider)];
  return (
    <span class={TILE} aria-hidden="true">
      {Logo ? <Logo size={LOGO_SIZE} /> : monogram(provider)}
    </span>
  );
}
