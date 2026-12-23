/** GET /api/whats-new: what each release changed, as server/whats_new.py answers it. */

/** A run of words drawn one way: plain, code, bold, italic, or a link when it has an address. */
export interface NewsPart {
  text: string;
  code: boolean;
  bold: boolean;
  italic: boolean;
  href: string;
}

export interface Change {
  /** The service it's about: a catalog key, 'agent', or '' for the whole tool. */
  service: string;
  headline: NewsPart[];
  points: NewsPart[][];
  pulls: { label: string; href: string }[];
}

export interface ChangeGroup {
  /** 'Added', 'Changed', 'Fixed' or 'Removed'. */
  title: string;
  changes: Change[];
}

export interface Release {
  /** '' for the changes not released yet. */
  version: string;
  date: string;
  groups: ChangeGroup[];
  is_new: boolean;
}

export interface WhatsNew {
  version: string;
  /** The version the new releases came after, '' when none was asked about. */
  since: string;
  releases: Release[];
  earlier: number;
}
