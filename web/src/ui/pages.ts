/**
 * The pages a service has besides its commands: S3's browser, at #/s3/browse, and Bedrock's chat, at #/bedrock_chat/chat. Each is drawn by the page itself from
 * what the server's own endpoints read (not from a View's report), and is listed first on its service's page and down
 * the side.
 */

import type { ComponentType } from "preact";
import type { Service } from "../api/types";
import { ChatPage } from "./chat/ChatPage";
import { S3Browser } from "./s3/S3Browser";

export interface ServicePage {
  /** The address's command part: #/<service>/<name>. */
  name: string;
  title: string;
  about: string;
  Page: ComponentType<{ service: Service; args: Record<string, string> }>;
}

const PAGES: Record<string, ServicePage[]> = {
  s3: [
    {
      name: "browse",
      title: "Browse",
      about: "Click through buckets and folders, search them, and look inside a file beside the list.",
      Page: S3Browser,
    },
  ],
  bedrock_chat: [
    {
      name: "chat",
      title: "Chat",
      about: "Ask a knowledge base questions and watch each answer being written, with the passages it cites.",
      Page: ChatPage,
    },
  ],
};

/** The pages a service has, besides its commands. */
export function pagesOf(service: string): ServicePage[] {
  return PAGES[service] ?? [];
}

/** The page an address names, when it names one rather than a command. */
export function pageFor(service: string, name: string): ServicePage | undefined {
  return pagesOf(service).find((page) => page.name === name);
}
