/**
 * A queue followed live while its page is open (api/live/messaging/queue): the newest sample, which carries every look
 * the server kept, until it's stopped here or the stream's minutes run out.
 */

import { useEffect, useState } from "preact/hooks";
import { followLive } from "../../api/events";
import type { QueueSample } from "../../api/messaging";
import type { NoteEvent } from "../../api/types";
import { liveQueueAddress } from "../../lib/liveQueue";

export interface LiveQueueState {
  sample: QueueSample | null;
  isFollowing: boolean;
  /** Why the last look failed, '' when it didn't. */
  note: string;
  /** Why it isn't following any more, '' while it is or when it was stopped here. */
  ended: string;
  toggle: () => void;
}

/** Follows the queue called `name`; nothing when it's ''. */
export function useLiveQueue(name: string): LiveQueueState {
  const [sample, setSample] = useState<QueueSample | null>(null);
  const [isFollowing, setFollowing] = useState(true);
  const [note, setNote] = useState("");
  const [ended, setEnded] = useState("");
  useEffect(() => {
    if (!name || !isFollowing) return;
    const end = (reason: string) => {
      setEnded(reason);
      setFollowing(false);
    };
    const stream = followLive(
      liveQueueAddress(name),
      {
        sample: (data) => {
          setSample(data as QueueSample);
          setNote("");
        },
        note: (data) => setNote((data as NoteEvent).text),
        done: (data) => end((data as { reason?: string } | null)?.reason ?? "The live stream ended."),
      },
      () => end("Lost the connection to the server."),
    );
    return () => stream.close();
  }, [name, isFollowing]);
  useEffect(() => {
    setFollowing(true);
    setEnded("");
    setNote("");
  }, [name]);
  const toggle = () => {
    setEnded("");
    setNote("");
    setFollowing(!isFollowing);
  };
  return { sample: sample?.queue === name ? sample : null, isFollowing, note, ended, toggle };
}
