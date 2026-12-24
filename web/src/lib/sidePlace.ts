/** Which edge of the page the services' side sits at: the left until someone moves it. */

export type SidePlace = "left" | "right";

/** The place read back from the browser's storage: the left when none was kept, or it isn't a place. */
export function sidePlaceFrom(text: string | null): SidePlace {
  return text === "right" ? "right" : "left";
}

/** The edge a click on the side's Move button takes it to. */
export function otherPlace(place: SidePlace): SidePlace {
  return place === "right" ? "left" : "right";
}
