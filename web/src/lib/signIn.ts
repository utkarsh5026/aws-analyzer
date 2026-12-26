/**
 * How the server stands with AWS, pure: when its sign-in is in the way of every page, and what a profile's line says.
 */

import type { AwsProfile, SignIn } from "../api/types";

/** What's known when the check itself couldn't be made: nothing, so nothing is said. */
export const UNCHECKED: SignIn = {
  state: "unchecked",
  profile: "",
  account: "",
  who: "",
  headline: "",
  words: "",
  steps: [],
  restart: false,
  error: "",
  profiles: [],
  region: "",
};

/** Whether nothing can be read until it's put right: only a sure "not signed in" is. */
export function standsInTheWay(found: SignIn): boolean {
  return found.state !== "ok" && found.state !== "unchecked";
}

/** What a profile's line says under its name: "IAM Identity Center · eu-west-1". */
export function profileWords(profile: AwsProfile): string {
  const code = profile.needs_code ? "asks for an MFA code in the terminal" : "";
  return [profile.signs_in_with, profile.region, code].filter(Boolean).join(" · ");
}
