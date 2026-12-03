/**
 * Bedrock chat's models as the server sends them (server/bedrock_models.py): the companies, each with its models,
 * each with every way to call it (on demand, a cross-region inference profile, or one of yours), where each sends
 * requests and what each costs, and which is in use. Times are ISO UTC.
 */

export type RouteKind = "on demand" | "cross-region" | "yours";

export interface ModelRoute {
  invoke_id: string;
  kind: RouteKind;
  /** 'This region', 'Global', 'US', 'Asia Pacific', ..., or your profile's name. */
  label: string;
  sends_to: string;
  price_in: number | null;
  price_out: number | null;
  /** Whether models() calls the model this way. */
  is_default: boolean;
  in_use: boolean;
}

export interface PageModel {
  id: string;
  name: string;
  status: string;
  in_use: boolean;
  routes: ModelRoute[];
}

export interface Provider {
  provider: string;
  models: PageModel[];
}

export interface ModelsPage {
  region: string;
  read_at: string;
  match: string;
  count: number;
  in_use: string;
  in_use_name: string;
  price_basis: string;
  providers: Provider[];
  problems: string[];
}
