/**
 * What this server may do in the account, in one place, so the bar, Home and each service's page all say the same
 * (pure). It reads; it uploads and copies S3 files only when started with --allow-uploads; and it runs a Lambda
 * function only when someone presses Invoke.
 */

import { S3 } from "./bucketPages";
import { LAMBDA } from "./pages";

export interface Access {
  /** The pill's words. */
  label: string;
  /** The whole of it, for the pill's tooltip. */
  about: string;
}

/** What the server may do, as the pills on the bar and on Home say it. */
export function accessOf(uploads: boolean): Access {
  if (uploads) {
    return {
      label: "Uploads on",
      about:
        "It reads AWS, uploads and copies S3 files when you ask, and runs a Lambda function when you press Invoke.",
    };
  }
  return {
    label: "Read-only",
    about: "It changes nothing in AWS. A Lambda function runs only when you press Invoke on its page.",
  };
}

/** What a service's page says of itself: that it only reads, and the one thing it does when asked, if there is one. */
export function serviceAccess(service: string, uploads: boolean): string {
  if (service === LAMBDA)
    return "Everything here only reads, except Invoke, which runs your function when you press it.";
  if (service === S3 && uploads) return "Everything here only reads, except the files you choose to upload or copy.";
  return "Everything here only reads.";
}
