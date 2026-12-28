/**
 * The page: the bar with its tabs, the page the address names (the search home, or a service's commands down the side
 * beside the page), the Ask drawer on the right of a thing's page while it's open, the finder over it all,
 * the code editor under the tabs alone when they show it, and the notices of commands that finished on another tab and of watched things that need attention.
 */

import { useEffect } from "preact/hooks";
import { followSessions } from "../agentSessions";
import type { Catalog } from "../api/types";
import { AGENT_PAGE } from "../lib/agent";
import { API_KIND, APIGATEWAY } from "../lib/apiPage";
import { clampAskWidth } from "../lib/askWidth";
import { ATHENA, GLUE_TABLE_KIND } from "../lib/athenaPage";
import { BEDROCK_CHAT, homeOf, movedTo, tabOfCommand } from "../lib/bedrock";
import { BUCKET_KIND, S3 } from "../lib/bucketPages";
import { isWorkspace } from "../lib/codeWorkspace";
import { ECS, SERVICE_KIND } from "../lib/ecs";
import { EXECUTION_KIND } from "../lib/executionPage";
import { FILE_KIND, fileTabLabel } from "../lib/filePage";
import { GLUE, JOB_KIND, JOB_RUN_KIND } from "../lib/glue";
import { IAM, ROLE_KIND } from "../lib/iam";
import { BEDROCK_KB, KB_KIND } from "../lib/kbPages";
import { MACHINE_KIND, STEPFUNCTIONS } from "../lib/machinePage";
import { MESSAGING } from "../lib/messagingPage";
import { FUNCTION_KIND, LAMBDA, pageForCommand } from "../lib/pages";
import { DATABASE_KIND, RDS } from "../lib/rds";
import { REDSHIFT, WAREHOUSE_KIND } from "../lib/redshift";
import { isPage } from "../lib/route";
import { RUN_KIND } from "../lib/runPage";
import { TRAINING_JOB_KIND } from "../lib/sagemakerPage";
import { standsInTheWay } from "../lib/signIn";
import { OPENSEARCH, STORE_KIND } from "../lib/storePage";
import { DYNAMODB, TABLE_KIND } from "../lib/tablePage";
import { titleCount } from "../lib/tabStatus";
import { SAGEMAKER } from "../lib/thisMachine";
import { VPC, VPC_KIND } from "../lib/vpcPage";
import { failingTiles, WATCH_PAGE } from "../lib/watch";
import { WHATS_NEW_PAGE } from "../lib/whatsNew";
import { followNotifications } from "../notifications";
import {
  askOpen,
  askWidth,
  catalog,
  currentRoute,
  finderOpen,
  hash,
  loadError,
  sideFolded,
  sidePlace,
  signIn,
} from "../state";
import { unseen } from "../tabActivity";
import { followWall, wall } from "../watch";
import { AgentPage } from "./agent/AgentPage";
import { AskDrawer } from "./agent/AskDrawer";
import { isServicePage, shownFocus } from "./agent/shownFocus";
import { ApiPage } from "./apigateway/ApiPage";
import { LazyGlueTablePage } from "./athena/LazyAthena";
import { Bar } from "./Bar";
import { BedrockTabs } from "./bedrock/BedrockTabs";
import { CommandPage } from "./CommandPage";
import { LazyTablePage } from "./dynamodb/LazyTablePage";
import { LazyEcsPage } from "./ecs/LazyEcs";
import { Finder } from "./Finder";
import { FunctionPage } from "./FunctionPage";
import { LazyJobPage, LazyJobRunPage } from "./glue/LazyGlue";
import { Home } from "./Home";
import { LazyRolePage } from "./iam/LazyIam";
import { KbPage } from "./kb/KbPage";
import { CodeEditorPage } from "./lambda/CodeEditorPage";
import { EDITOR_ON } from "./lambda/codeLinks";
import { LazyRunPage } from "./lambda/run/LazyRunPage";
import { LOADING } from "./look";
import { LazyThingPage } from "./messaging/LazyMessaging";
import { usePageEntrance } from "./motion";
import { Notices } from "./Notices";
import { WhatsNewPage } from "./news/WhatsNewPage";
import { HomeShow } from "./nim/home/HomeShow";
import { Trouble } from "./nim/Said";
import { LazyStorePage } from "./opensearch/LazyStorePage";
import { pageFor, wholePageOf } from "./pages";
import { RegionGate } from "./RegionGate";
import { LazyDatabasePage } from "./rds/LazyRds";
import { LazyWarehousePage } from "./redshift/LazyRedshift";
import { ServicePage } from "./ServicePage";
import { Side } from "./Side";
import { SignInGate } from "./SignInGate";
import { Tray } from "./s3/arrivals/Tray";
import { BucketPage } from "./s3/BucketPage";
import { FilePage } from "./s3/FilePage";
import { LazyTrainingJobPage } from "./sagemaker/LazySageMaker";
import { LazyExecutionPage } from "./stepfunctions/LazyExecutionPage";
import { LazyMachinePage } from "./stepfunctions/LazyMachinePage";
import { VpcPage } from "./vpc/VpcPage";
import { LazyWatchPage } from "./watch/LazyWatchPage";
import { useWatchKey } from "./watch/WatchButton";

const MAIN = [
  "aa-main tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline:2px_solid_var(--focus)]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:[outline-offset:2px]",
  "tw:[:where(&)_:is(a,button,input,select):focus-visible]:rounded-md tw:min-w-0 tw:pt-7",
  "tw:px-[clamp(18px,3vw,44px)] tw:pb-20 tw:[outline:none]",
].join(" ");
const SHELL = [
  "aa-shell tw:grid tw:grid-cols-[var(--side)_minmax(0,1fr)] tw:min-h-[calc(100vh_-_var(--bar))]",
  "tw:[&.aa-wide]:grid-cols-[minmax(0,1fr)]",
  "tw:[&.aa-side-folded:not(.aa-wide)]:grid-cols-[var(--rail)_minmax(0,1fr)]",
  "tw:[@media(max-width:820px)]:grid-cols-[1fr]",
  "tw:[@media(max-width:820px)]:[&:is(html_*).aa-side-folded:not(.aa-wide)]:grid-cols-[1fr]",
  "tw:[&.aa-asking:not(.aa-wide)]:grid-cols-[var(--side)_minmax(0,1fr)_var(--ask)]",
  "tw:[&.aa-asking.aa-side-folded:not(.aa-wide)]:grid-cols-[var(--rail)_minmax(0,1fr)_var(--ask)]",
  "tw:[@media(min-width:821px)]:[&.aa-side-right:not(.aa-wide)]:grid-cols-[minmax(0,1fr)_var(--side)]",
  "tw:[@media(min-width:821px)]:[&.aa-side-right.aa-side-folded:not(.aa-wide)]:grid-cols-[minmax(0,1fr)_var(--rail)]",
  "tw:[@media(min-width:821px)]:[&.aa-side-right.aa-asking:not(.aa-wide)]:grid-cols-[minmax(0,1fr)_var(--ask)_var(--side)]",
  "tw:[@media(min-width:821px)]:[&.aa-side-right.aa-asking.aa-side-folded:not(.aa-wide)]:grid-cols-[minmax(0,1fr)_var(--ask)_var(--rail)]",
  "tw:[--ask:clamp(360px,30vw,460px)]",
].join(" ");

/** Services whose pages took the place of every report. */
const HAS_NO_REPORTS = new Set([OPENSEARCH, ATHENA, SAGEMAKER, DYNAMODB, STEPFUNCTIONS, APIGATEWAY, VPC, MESSAGING]);
const TITLE = "aws-analyzer";

/** A report's address from before its pages (Lambda's, OpenSearch's, Athena's, SageMaker's, DynamoDB's, API Gateway's, VPC's, messaging's, Bedrock chat's): it opens the page that took its place. */
function Moved({ target }: { target: string }) {
  useEffect(() => location.replace(target), [target]);
  return <p class={LOADING}>Opening its page…</p>;
}

function Page({ loaded }: { loaded: Catalog }) {
  const route = currentRoute();
  const service = loaded.services.find((each) => each.key === route.service);
  const command = service?.commands.find((each) => each.name === route.command);
  const page = service ? pageFor(service.key, route.command) : undefined;
  const isFunctionPage = service?.key === LAMBDA && isPage(route) && route.command === `@${FUNCTION_KIND}`;
  const isRunPage = service?.key === LAMBDA && isPage(route) && route.command === `@${RUN_KIND}`;
  const isKbPage = service?.key === BEDROCK_KB && isPage(route) && route.command === `@${KB_KIND}`;
  const isBucketPage = service?.key === S3 && isPage(route) && route.command === `@${BUCKET_KIND}`;
  const isFilePage = service?.key === S3 && isPage(route) && route.command === `@${FILE_KIND}`;
  const isVpcPage = service?.key === VPC && isPage(route) && route.command === `@${VPC_KIND}`;
  const isEcsPage = service?.key === ECS && isPage(route) && route.command === `@${SERVICE_KIND}`;
  const isRolePage = service?.key === IAM && isPage(route) && route.command === `@${ROLE_KIND}`;
  const isJobPage = service?.key === GLUE && isPage(route) && route.command === `@${JOB_KIND}`;
  const isJobRunPage = service?.key === GLUE && isPage(route) && route.command === `@${JOB_RUN_KIND}`;
  const isDatabasePage = service?.key === RDS && isPage(route) && route.command === `@${DATABASE_KIND}`;
  const isWarehousePage = service?.key === REDSHIFT && isPage(route) && route.command === `@${WAREHOUSE_KIND}`;
  const isApiPage = service?.key === APIGATEWAY && isPage(route) && route.command === `@${API_KIND}`;
  const isMachinePage = service?.key === STEPFUNCTIONS && isPage(route) && route.command === `@${MACHINE_KIND}`;
  const isExecutionPage = service?.key === STEPFUNCTIONS && isPage(route) && route.command === `@${EXECUTION_KIND}`;
  const isTablePage = service?.key === DYNAMODB && isPage(route) && route.command === `@${TABLE_KIND}`;
  const isStorePage = service?.key === OPENSEARCH && isPage(route) && route.command === `@${STORE_KIND}`;
  const isGlueTablePage = service?.key === ATHENA && isPage(route) && route.command === `@${GLUE_TABLE_KIND}`;
  const isTrainingJobPage = service?.key === SAGEMAKER && isPage(route) && route.command === `@${TRAINING_JOB_KIND}`;
  const isMessagingPage = service?.key === MESSAGING && isPage(route);
  const isThingPage = Boolean(service) && isPage(route);

  const waiting = unseen.value.size + failingTiles(wall.value).length;
  const isAgent = route.service === AGENT_PAGE;
  const isWhatsNew = route.service === WHATS_NEW_PAGE;
  const isWatch = route.service === WATCH_PAGE;
  useEffect(() => {
    const count = titleCount(waiting);
    if (isAgent) document.title = `${count}Agent · ${TITLE}`;
    else if (isWatch) document.title = `${count}Watch · ${TITLE}`;
    else if (isWhatsNew) document.title = `${count}What's new · ${TITLE}`;
    else if (isFilePage) document.title = `${count}${fileTabLabel(route.name, route.args)} · ${TITLE}`;
    else if (isThingPage) document.title = `${count}${route.name} · ${service?.title} · ${TITLE}`;
    else if (page && service) document.title = `${count}${page.title} · ${service.title} · ${TITLE}`;
    else if (command && service) document.title = `${count}${command.name} · ${service.title} · ${TITLE}`;
    else document.title = `${count}${service ? `${service.title} · ${TITLE}` : TITLE}`;
  }, [service, command, route.name, route.args.tab, page, waiting, isAgent, isWhatsNew, isWatch]);

  if (isWhatsNew) return <WhatsNewPage />;
  if (signIn.value && standsInTheWay(signIn.value)) return <SignInGate found={signIn.value} />;
  if (!loaded.region) return signIn.value ? <RegionGate /> : <p class={LOADING}>Checking your AWS sign-in…</p>;
  if (isAgent) return <AgentPage />;
  if (isWatch) return <LazyWatchPage />;

  if (service && isFunctionPage) return <FunctionPage service={service} route={route} />;
  if (service && isRunPage) return <LazyRunPage service={service} route={route} />;
  if (service && isKbPage) return <KbPage service={service} route={route} />;
  if (service && isBucketPage) return <BucketPage service={service} route={route} />;
  if (service && isFilePage) return <FilePage service={service} route={route} />;
  if (service && isVpcPage) return <VpcPage service={service} route={route} />;
  if (service && isEcsPage) return <LazyEcsPage service={service} route={route} />;
  if (service && isJobPage) return <LazyJobPage service={service} route={route} />;
  if (service && isJobRunPage) return <LazyJobRunPage service={service} route={route} />;
  if (service && isDatabasePage) return <LazyDatabasePage service={service} route={route} />;
  if (service && isWarehousePage) return <LazyWarehousePage service={service} route={route} />;
  if (service && isApiPage) return <ApiPage service={service} route={route} />;
  if (service && isMachinePage) return <LazyMachinePage service={service} route={route} />;
  if (service && isExecutionPage) return <LazyExecutionPage service={service} route={route} />;
  if (service && isTablePage) return <LazyTablePage service={service} route={route} />;
  if (service && isStorePage) return <LazyStorePage service={service} route={route} />;
  if (service && isRolePage) return <LazyRolePage service={service} route={route} />;
  if (service && isGlueTablePage) return <LazyGlueTablePage service={service} route={route} />;
  if (service && isTrainingJobPage) return <LazyTrainingJobPage service={service} route={route} />;
  if (service && isMessagingPage) return <LazyThingPage service={service} route={route} />;
  const moved = movedTo(route);
  if (moved) return <Moved target={moved} />;
  if (service && page) return <page.Page service={service} args={route.args} />;
  if (service && command && HAS_NO_REPORTS.has(service.key))
    return <Moved target={pageForCommand(service.key, command.name, route.args) ?? `#/${service.key}`} />;
  const lambdaPlace = service?.key === LAMBDA && command ? pageForCommand(LAMBDA, command.name, route.args) : null;
  if (lambdaPlace) return <Moved target={lambdaPlace} />;
  if (service && command)
    return (
      <>
        {service.key === BEDROCK_CHAT ? <BedrockTabs on={tabOfCommand(command.name)} /> : null}
        <div class={service.key === BEDROCK_CHAT ? "tw:pt-6" : undefined}>
          <CommandPage key={hash.value} service={service} command={command} route={route} />
        </div>
      </>
    );
  if (service) return <ServicePage service={service} />;
  return <Home loaded={loaded} />;
}

function Main() {
  const { service, command, name } = currentRoute();
  const main = usePageEntrance(service === AGENT_PAGE ? service : [service, command, name].join("/"));
  const loaded = catalog.value;
  return (
    <main ref={main} class={MAIN} id="main" tabindex={-1}>
      {loaded ? (
        <Page loaded={loaded} />
      ) : loadError.value ? (
        <Trouble>{`Couldn't load the services: ${loadError.value}`}</Trouble>
      ) : (
        <p class={LOADING}>Loading the services…</p>
      )}
    </main>
  );
}

/** Whether the server can read AWS: the catalog is loaded, and it knows which region to read. */
function canRead(): boolean {
  return Boolean(catalog.value?.region) && !(signIn.value && standsInTheWay(signIn.value));
}

function isFinderKey(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
}

/** The drawer's dragged width, as the shell's --ask, when it's open and someone dragged it. */
function askStyle(isAsking: boolean) {
  const width = askWidth.value;
  if (!isAsking || width === null) return undefined;
  return { "--ask": `${clampAskWidth(width, window.innerWidth)}px` };
}

export function App() {
  useWatchKey();
  const isReady = canRead();
  useEffect(() => {
    if (!isReady) return;
    followWall();
    followNotifications();
    followSessions();
  }, [isReady]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!isFinderKey(event) || !canRead()) return;
      event.preventDefault();
      finderOpen.value = true;
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);

  const isInWorkspace = isReady && isWorkspace(currentRoute());
  const focus = shownFocus();
  const isInEditor = isServicePage() && currentRoute().args.editor === EDITOR_ON;
  const isAsking = Boolean(focus) && askOpen.value && !isInEditor;
  const shell = [
    SHELL,
    isServicePage() ? "" : " aa-wide",
    sideFolded.value || wholePageOf(homeOf(currentRoute().service)) ? " aa-side-folded" : "",
    isAsking ? " aa-asking" : "",
    sidePlace.value === "right" ? " aa-side-right" : "",
  ].join("");
  return (
    <>
      <Bar isSlim={isInWorkspace} />
      {isInWorkspace ? (
        <CodeEditorPage args={currentRoute().args} />
      ) : (
        <div class={shell} style={askStyle(isAsking)}>
          {isServicePage() ? <Side /> : null}
          <Main />
          {focus && isAsking ? <AskDrawer focus={focus} /> : null}
        </div>
      )}
      <Tray />
      <Finder />
      <Notices />
      <HomeShow />
    </>
  );
}
