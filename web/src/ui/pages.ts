/**
 * The pages a service has besides its commands: S3's browser with its Analytics, at #/s3 (and #/s3/browse), and Why 403?, at #/s3/why403, Lambda's function list, at
 * #/lambda_functions (and #/lambda_functions/list, with a region), Step Functions' state machine list, at #/stepfunctions (and #/stepfunctions/machines), API Gateway's API list, at #/apigateway (and #/apigateway/apis, in place of apis()), the VPC list, at #/vpc (and #/vpc/vpcs, in place of vpcs()), the knowledge base list, at #/bedrock_kb/kbs (in place of kbs()), DynamoDB's table list, at #/dynamodb/tables (in place of tables()), the OpenSearch list, at #/opensearch/stores (in place of overview()), Bedrock's chat, test runs and models, at #/bedrock_kb/chat, test and models, SageMaker's This machine, at #/sagemaker_env/machine, and SQS, SNS and EventBridge's page and Athena's, a page per
 * tab (#/messaging, #/athena/queries, #/sagemaker_env/training, ...), which take the place of the commands of those names. Amazon ECS's services are at #/ecs (and #/ecs/services), Glue's jobs at #/glue (and #/glue/jobs), IAM's roles at #/iam (and #/iam/roles), RDS's databases at #/rds (and #/rds/databases), Redshift's warehouses at #/redshift (and #/redshift/warehouses). Each is drawn by the page itself from
 * what the server's own endpoints read (not from a View's report), and is listed first on its service's page and down
 * the side.
 */

import type { ComponentType } from "preact";
import type { Service } from "../api/types";
import { API_LIST_PAGE } from "../lib/apiPage";
import { ATHENA_TABS, OVERVIEW_TAB } from "../lib/athenaPage";
import { CHAT_PAGE, CONNECTIONS_PAGE, MODELS_PAGE, TEST_PAGE } from "../lib/bedrock";
import { WHY403_PAGE } from "../lib/bucketPages";
import { ECS, SERVICE_LIST_PAGE } from "../lib/ecs";
import { LIST_PAGE } from "../lib/functionList";
import { GLUE, JOB_LIST_PAGE } from "../lib/glue";
import { IAM, ROLE_LIST_PAGE } from "../lib/iam";
import { KB_LIST_PAGE } from "../lib/kbList";
import { CLOUDWATCH_LOGS, LINES_TAB, LOGS_TABS } from "../lib/logsPage";
import { MACHINES_PAGE } from "../lib/machinePage";
import { OVERVIEW_TAB as MESSAGING_OVERVIEW, MESSAGING_TABS } from "../lib/messagingPage";
import { DATABASE_LIST_PAGE, RDS } from "../lib/rds";
import { REDSHIFT, WAREHOUSE_LIST_PAGE } from "../lib/redshift";
import { analyticsRoute } from "../lib/s3Analytics";
import { MACHINE_TAB, SAGEMAKER_TABS } from "../lib/sagemakerPage";
import { STORE_LIST_PAGE } from "../lib/storePage";
import { TABLE_LIST_PAGE } from "../lib/tableList";
import { SAGEMAKER } from "../lib/thisMachine";
import { VPC_LIST_PAGE } from "../lib/vpcPage";
import { LazyApiList } from "./apigateway/LazyApiList";
import { athenaTabPage } from "./athena/LazyAthena";
import { ModelsPage } from "./bedrock/ModelsPage";
import { TestPage } from "./bedrock/TestPage";
import { ChatPage } from "./chat/ChatPage";
import { LazyTableList } from "./dynamodb/LazyTableList";
import { LazyEcsList } from "./ecs/LazyEcs";
import { LazyGlueList } from "./glue/LazyGlue";
import { LazyRoleList } from "./iam/LazyIam";
import { LazyRegionConnections } from "./kb/LazyConnections";
import { LazyKbList } from "./kb/LazyKbList";
import { FunctionList } from "./lambda/FunctionList";
import { logsTabPage } from "./logs/LazyLogs";
import { messagingTabPage } from "./messaging/LazyMessaging";
import { LazyStoreList } from "./opensearch/LazyStoreList";
import { LazyDatabaseList } from "./rds/LazyRds";
import { LazyWarehouseList } from "./redshift/LazyRedshift";
import { S3Browser } from "./s3/S3Browser";
import { Why403Page } from "./s3/Why403Page";
import { sagemakerTabPage } from "./sagemaker/LazySageMaker";
import { LazyMachineList } from "./stepfunctions/LazyMachineList";
import { LazyVpcList } from "./vpc/LazyVpcList";

export interface ServicePage {
  /** The address's command part: #/<service>/<name>. */
  name: string;
  title: string;
  about: string;
  Page: ComponentType<{ service: Service; args: Record<string, string> }>;
  /** Whether it's all the service has here: its address (#/<service>) opens it, with no menu beside it. */
  isWholeService?: boolean;
  /** Where it checks the service for what needs attention, for a whole service's page that does so on a click. */
  checksAt?: string;
}

const PAGES: Record<string, ServicePage[]> = {
  s3: [
    {
      name: "browse",
      title: "Browse",
      about:
        "Click through buckets and folders, look inside a file beside the list, and see what takes the space, what it costs and what to clean up.",
      Page: S3Browser,
      isWholeService: true,
      checksAt: analyticsRoute(""),
    },
    {
      name: WHY403_PAGE,
      title: "Why 403?",
      about: "Find out why S3 says Access Denied: six read-only checks, and the change that fixes it.",
      Page: Why403Page,
    },
  ],
  lambda_functions: [
    {
      name: LIST_PAGE,
      title: "Functions",
      about:
        "Every function in the region, the ones worth a look first. Pick one to see it at a glance; Analyze says what to fix.",
      Page: FunctionList,
      isWholeService: true,
    },
  ],
  stepfunctions: [
    {
      name: MACHINES_PAGE,
      title: "State machines",
      about:
        "Every state machine in the region, the failing ones first. Pick one to see it at a glance; Analyze says what to fix.",
      Page: LazyMachineList,
      isWholeService: true,
    },
  ],
  apigateway: [
    {
      name: API_LIST_PAGE,
      title: "APIs",
      about:
        "Every REST, HTTP and WebSocket API in the region, the failing and open ones first, with how close each comes to its time limit.",
      Page: LazyApiList,
      isWholeService: true,
    },
  ],
  vpc: [
    {
      name: VPC_LIST_PAGE,
      title: "VPCs",
      about:
        "Every VPC in the region, the ones where something can't get out first, with what runs in each and what it costs.",
      Page: LazyVpcList,
      isWholeService: true,
    },
  ],
  [ECS]: [
    {
      name: SERVICE_LIST_PAGE,
      title: "Services",
      about:
        "Every ECS service in every cluster, the ones that are down first, with why their tasks stopped and what they cost.",
      Page: LazyEcsList,
      isWholeService: true,
    },
  ],
  [IAM]: [
    {
      name: ROLE_LIST_PAGE,
      title: "Roles",
      about:
        "Every IAM role in the account, the ones that are too open or can do too much first, with who uses each and when.",
      Page: LazyRoleList,
      isWholeService: true,
    },
  ],
  [GLUE]: [
    {
      name: JOB_LIST_PAGE,
      title: "Jobs",
      about:
        "Every Glue job in the region, the ones that are failing first, with why, how long they take and their cost.",
      Page: LazyGlueList,
      isWholeService: true,
    },
  ],
  [RDS]: [
    {
      name: DATABASE_LIST_PAGE,
      title: "Databases",
      about:
        "Every RDS and Aurora database in the region, what needs a look first, what each is closest to running out of and its cost.",
      Page: LazyDatabaseList,
      isWholeService: true,
    },
  ],
  [REDSHIFT]: [
    {
      name: WAREHOUSE_LIST_PAGE,
      title: "Warehouses",
      about:
        "Every Redshift cluster and Serverless workgroup in the region, what needs a look first, how much each is used and its cost.",
      Page: LazyWarehouseList,
      isWholeService: true,
    },
  ],
  bedrock_kb: [
    {
      name: KB_LIST_PAGE,
      title: "Knowledge bases",
      about:
        "Every knowledge base in the region, the failing ones first. Pick one to see it at a glance; Analyze says what to fix.",
      Page: LazyKbList,
      isWholeService: true,
    },
    {
      name: CONNECTIONS_PAGE,
      title: "Connections",
      about: "Every bucket, knowledge base, vector database and model on one map, and what depends on what.",
      Page: LazyRegionConnections,
    },
    {
      name: CHAT_PAGE,
      title: "Chat",
      about: "Ask a knowledge base questions and watch each answer being written, with the passages it cites.",
      Page: ChatPage,
    },
    {
      name: TEST_PAGE,
      title: "Test",
      about: "Ask many questions at once and see which model and settings answer best.",
      Page: TestPage,
    },
    {
      name: MODELS_PAGE,
      title: "Models",
      about: "The models you can chat with, by company, and what each way to call one costs.",
      Page: ModelsPage,
    },
  ],
  dynamodb: [
    {
      name: TABLE_LIST_PAGE,
      title: "Tables",
      about:
        "Every table in the region, the throttled and unprotected ones first, with what each holds, how busy it is and what it costs.",
      Page: LazyTableList,
      isWholeService: true,
    },
  ],
  opensearch: [
    {
      name: STORE_LIST_PAGE,
      title: "Collections and domains",
      about:
        "Every Serverless collection and domain in the region, the ones open to anyone or in trouble first, with what they cost.",
      Page: LazyStoreList,
      isWholeService: true,
    },
  ],
  messaging: MESSAGING_TABS.map((tab) => ({
    name: tab.key,
    title: tab.label,
    about: tab.about,
    Page: messagingTabPage(tab.key),
    isWholeService: tab.key === MESSAGING_OVERVIEW,
  })),
  athena: ATHENA_TABS.map((tab) => ({
    name: tab.key,
    title: tab.label,
    about: tab.about,
    Page: athenaTabPage(tab.key),
    isWholeService: tab.key === OVERVIEW_TAB,
  })),
  [CLOUDWATCH_LOGS]: LOGS_TABS.map((tab) => ({
    name: tab.key,
    title: tab.label,
    about: tab.about,
    Page: logsTabPage(tab.key),
    isWholeService: tab.key === LINES_TAB,
  })),
  [SAGEMAKER]: SAGEMAKER_TABS.map((tab) => ({
    name: tab.key,
    title: tab.label,
    about: tab.about,
    Page: sagemakerTabPage(tab.key),
    isWholeService: tab.key === MACHINE_TAB,
  })),
};

/**
 * The address that checks a service for what needs attention, '' when none does: its own page leads with the check, S3's
 * Analytics of every bucket is it, and a service whose list is its page (Lambda's functions) says on each line what the
 * check would.
 */
export function checkPlace(service: Service): string {
  if (!service.checkable) return "";
  const whole = wholePageOf(service.key);
  return whole ? (whole.checksAt ?? "") : `#/${service.key}`;
}

/** The pages a service has, besides its commands. */
export function pagesOf(service: string): ServicePage[] {
  return PAGES[service] ?? [];
}

/** The page that is all a service has (Lambda's function list), which its own address opens. */
export function wholePageOf(service: string): ServicePage | undefined {
  return pagesOf(service).find((page) => page.isWholeService);
}

/** The page an address names, when it names one rather than a command. */
export function pageFor(service: string, name: string): ServicePage | undefined {
  return name ? pagesOf(service).find((page) => page.name === name) : wholePageOf(service);
}
