/**
 * What this server may do in the account, in one place, so the bar, Home and each service's page all say the same
 * (pure). It reads; it uploads and copies S3 files only when started with --allow-uploads; and it runs a Lambda
 * function, starts an execution or sends a test call to an API only when someone presses the button that says so.
 */

import { S3 } from "./bucketPages";

const STEP_FUNCTIONS = "stepfunctions";
const API_GATEWAY = "apigateway";

export interface Access {
  /** The pill's words. */
  label: string;
  /** The whole of it, for the pill's tooltip. */
  about: string;
}

/** What the server may do, as the pills on the bar and on Home say it; a demo's account is made up, so it may do all. */
export function accessOf(uploads: boolean, isDemo = false): Access {
  if (isDemo) {
    return {
      label: "Demo data",
      about:
        "This AWS account is made up. Nothing reaches AWS or costs anything, so press whatever you like: it's all gone when the demo stops. Run aws-analyzer serve to read your own.",
    };
  }
  if (uploads) {
    return {
      label: "Uploads on",
      about:
        "It reads AWS, uploads and copies S3 files when you ask, and runs a Lambda function, a state machine or a test call to your API when you press Invoke, Start execution or Send.",
    };
  }
  return {
    label: "Read-only",
    about:
      "It only reads AWS. A Lambda function, a state machine or a test call to your API runs only when you press Invoke, Start execution or Send on its page.",
  };
}

/** What a service's page says of itself: that it only reads, and the one thing it does when asked, if there is one. */
export function serviceAccess(service: string, uploads: boolean): string {
  if (service === STEP_FUNCTIONS)
    return "Everything here only reads, except Start execution, which runs your state machine when you press it.";
  if (service === API_GATEWAY)
    return "Everything here only reads, except a test call, which goes to your API when you press Send (GET, HEAD or OPTIONS only).";
  if (service === S3 && uploads) return "Everything here only reads, except the files you choose to upload or copy.";
  return "Everything here only reads.";
}
