/**
 * The blocks the page has no component for yet, drawn as the HTML the server's Views made for them (they escape
 * what AWS returns), each in a box with its service's class so the service's stylesheet, put in the page once
 * (GET /api/style/<service>), reaches it. This module and the stylesheet's are the only places the page inserts
 * HTML; every block that gets a component leaves it.
 */

import { useEffect, useLayoutEffect, useRef } from "preact/hooks";
import { api } from "../api/client";

const STYLE_ATTRIBUTE = "data-aa-service-style";
const asked = new Set<string>();

function addStyle(service: string, css: string) {
  const style = document.createElement("style");
  style.setAttribute(STYLE_ATTRIBUTE, service);
  style.textContent = css;
  document.head.append(style);
}

/** Puts a service's report stylesheet in the page, once, the first time one of its reports is drawn. */
export function useServiceStyle(service: string) {
  useEffect(() => {
    if (!service || asked.has(service)) return;
    asked.add(service);
    api<{ css: string }>(`api/style/${encodeURIComponent(service)}`)
      .then((answer) => addStyle(service, answer.css))
      .catch(() => asked.delete(service));
  }, [service]);
}

/** A block as its HTML, in its service's box. */
export function HtmlBlock({ html, boxClass }: { html: string; boxClass: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.innerHTML = html;
  }, [html]);
  return (
    <div
      ref={box}
      class={`aa-b-html tw:[.aa-b-report_>_&]:overflow-x-auto tw:[.aa-b-head_>_&]:overflow-x-auto ${boxClass}`}
    />
  );
}

/** A table cell of a type the server draws as HTML (a knowledge base file's link). */
export function HtmlCell({ html }: { html: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.innerHTML = html;
  }, [html]);
  return <span ref={box} />;
}
