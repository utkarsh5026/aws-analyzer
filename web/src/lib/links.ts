/**
 * Where a thing opens in the app, whichever page names it: a Lambda function's wiring, what a state machine calls, a
 * knowledge base's connections, an API's backends, what runs in a VPC. One table of pages by kind (`thingPage`), and
 * the same from an ARN (`arnPage`), which gives no link to what this server can't read rather than another thing of
 * the same name.
 */

import { apiPage } from "./apiPage";
import { readArn, withoutQualifier } from "./arn";
import { athenaPage, CRAWLERS_TAB, glueTablePage, QUERIES_TAB, TABLES_TAB } from "./athenaPage";
import { bucketPage } from "./bucketPages";
import { servicePage } from "./ecs";
import { jobPage } from "./glue";
import { rolePage } from "./iam";
import { kbPage } from "./kbPages";
import { groupLinesPage } from "./logsPage";
import { machinePage } from "./machinePage";
import { messagingPage } from "./messagingPage";
import { functionPage, openRoute } from "./pages";
import { databasePage } from "./rds";
import { warehousePage } from "./redshift";
import { routeFor } from "./route";
import { ENDPOINTS_TAB, sagemakerPage } from "./sagemakerPage";
import { storePage } from "./storePage";
import { vpcPage } from "./vpcPage";

/** What the server reads: the region, and the account ('' when it isn't known). */
export interface Home {
  region: string;
  account: string;
}

type Options = Record<string, string>;

/** A model's inference profile starts with where it runs, which the models page lists it without. */
const GEOGRAPHY = /^(us|eu|apac|jp|au|ca|us-gov|global)\./;

/** A kind's page, for a page with tabs on the tab asked for ('' for its first) with that tab's options. */
const PAGE_OF_KIND: Record<string, (name: string, tab: string, options: Options) => string> = {
  function: functionPage,
  state_machine: (name, tab, options) => machinePage(name, tab, undefined, options),
  table: (table) => openRoute("dynamodb", "table_info", { table }),
  queue: (name) => openRoute("messaging", "queue_info", { name }),
  topic: (name) => openRoute("messaging", "topic_info", { name }),
  rule: (name) => openRoute("messaging", "rule_info", { name }),
  bus: () => messagingPage("rules"),
  bucket: bucketPage,
  workgroup: (workgroup) => athenaPage(QUERIES_TAB, { workgroup }),
  database: (database) => athenaPage(TABLES_TAB, { database }),
  glue_table: (name) => glueTablePage(name),
  crawler: (crawler) => athenaPage(CRAWLERS_TAB, { crawler }),
  training_job: (name) => openRoute("sagemaker_env", "training_job", { name }),
  endpoint: () => sagemakerPage(ENDPOINTS_TAB),
  pipeline: (pipeline) => openRoute("sagemaker_env", "pipeline_run", { pipeline }),
  kb: kbPage,
  model: (name) => routeFor("bedrock_kb", "models", { q: name.replace(GEOGRAPHY, "") }),
  api: (name) => apiPage(name),
  domain: storePage,
  store: storePage,
  vpc: (name) => vpcPage(name),
  role: (name) => rolePage(name),
  glue_job: (name) => jobPage(name),
  rds_instance: (name) => databasePage(`instance/${name}`),
  rds_cluster: (name) => databasePage(`cluster/${name}`),
  redshift_cluster: (name) => warehousePage(`cluster/${name}`),
  redshift_workgroup: (id) => warehousePage(`serverless/${id}`),
  ecs_service: (ref) => servicePage(ref),
  log_group: (name) => groupLinesPage([name]),
};

const RESIDENT_KINDS: Record<string, string> = { lambda: "function", opensearch: "domain" };

/** Where a thing opens, by its kind and name; null for one without a name or a kind the app has no page for. */
export function thingPage(kind: string, name: string, tab = "", options: Options = {}): string | null {
  const page = PAGE_OF_KIND[kind];
  return page && name ? page(name, tab, options) : null;
}

/** Where what an API's route calls opens: a Lambda function's page; null for the others. */
export function backendRoute(backend: { kind: string; label: string }): string | null {
  return backend.kind === "Lambda" ? thingPage("function", backend.label) : null;
}

/** Where what runs in a VPC opens, by EC2's word for it: a Lambda function's or an OpenSearch domain's page. */
export function residentRoute(kind: string, name: string): string | null {
  const known = RESIDENT_KINDS[kind];
  return known ? thingPage(known, name) : null;
}

/**
 * Where an ARN's thing opens; null when the app has no page for it, or it's in an account or region the server doesn't
 * read. A Lambda function in another region does open: its page takes the whole ARN and reads it there.
 */
export function arnPage(arn: string, home: Home): string | null {
  const thing = readArn(arn);
  if (!thing) return null;
  if (thing.account && home.account && thing.account !== home.account) return null;
  const isElsewhere = Boolean(thing.region && home.region && thing.region !== home.region);
  if (!isElsewhere) return thingPage(thing.kind, thing.name);
  return thing.kind === "function" ? functionPage(withoutQualifier(arn)) : null;
}
