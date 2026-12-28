/** The notification centre, as /api/notifications answers it (server/notifications/center.py). */

export interface Notification {
  id: string;
  /** Who tells it: Watch, a command that finished on another tab, or something the reader started. */
  source:
    | "watch"
    | "command"
    | "invoke"
    | "execution"
    | "sync"
    | "glue_run"
    | "training_job"
    | "pipeline_run"
    | "deployment"
    | "agent"
    | "chat"
    | "copy"
    | "upload";
  service: string;
  tone: "bad" | "ok";
  title: string;
  more: string;
  /** The page that shows it, opened by a link that says `action`. */
  href: string;
  /** ISO 8601. */
  at: string;
  action: string;
  /** What it's about, as a watched thing's tile ID names it ('function|orders-etl'), '' for nothing in particular. */
  thing: string;
  /** '' for what happened once; a failure is going on, then recovered, or let go when it stops being watched. */
  state: "" | "going_on" | "recovered" | "let_go";
  ended_at: string | null;
  is_read: boolean;
}

/** Something the reader started, or opened while it ran, that hasn't ended; its notification will have the same ID. */
export interface UnderWay extends Pick<Notification, "id" | "source" | "service" | "title" | "href" | "at"> {
  /** Whether it's only followed, so that it can be let go: its end is then not told. */
  can_drop: boolean;
}

export interface NotificationList {
  /** Newest first. */
  notifications: Notification[];
  /** Oldest first. */
  under_way: UnderWay[];
  /** Changes whenever they do; the wall carries it too, so the page knows when to ask again. */
  revision: string;
}
