/**
 * Where a link in an answer opens (a finding's command, a closer look): the Agent page opens each in a new tab; the
 * Ask drawer opens one about the page's own thing on that page, so following it keeps the drawer beside it.
 */

import { createContext } from "preact";
import { openInNewTab } from "../../state";

export const OpenLink = createContext<(address: string) => void>(openInNewTab);
