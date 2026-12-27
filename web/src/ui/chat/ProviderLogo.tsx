/**
 * A model company's logo, from react-icons (Simple Icons' brand marks, Font Awesome's Amazon, Remix's OpenAI and
 * Zhipu), drawn in the text's colour on a small tile; a company with no logo there gets its first letter. Imported
 * only by the models page and the agent's model menu, which load with import(), so the page's first load carries none of it.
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
  SiOllama,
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
  ollama: SiOllama,
  zhipu: RiZhipuAiFill,
};

const TILE = [
  "aa-ml-logo tw:flex-none tw:grid tw:place-items-center tw:w-8 tw:h-8 tw:rounded-lg tw:border",
  "tw:border-line-2 tw:bg-paper-2 tw:text-ink tw:font-semibold tw:text-[.95rem]",
].join(" ");
const LOGO_SIZE = 17;
const BARE = "aa-ml-logo tw:flex-none tw:grid tw:place-items-center tw:w-5 tw:h-5 tw:font-semibold tw:text-[.9rem]";

/**
 * The company's logo on a tile, or `bare` for a line too low for one; hidden from screen readers since its name is
 * beside it.
 */
export function ProviderLogo({ provider, bare = false }: { provider: string; bare?: boolean }) {
  const Logo = LOGOS[logoOf(provider)];
  return (
    <span class={bare ? BARE : TILE} aria-hidden="true">
      {Logo ? <Logo size={LOGO_SIZE} /> : monogram(provider)}
    </span>
  );
}
