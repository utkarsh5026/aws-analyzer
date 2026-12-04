// Screenshots of the served page for /redesign, in light and dark, with any script error printed.
//   node shoot.js OUT_DIR '#/lambda_functions/@function/orders-etl' [.wait-selector] [prototype.html]
// With a prototype (a file holding <style id="proto-css">, <template id="proto-html"> and <script id="proto-js">),
// it replaces the element matched by its data-replace attribute with the prototype, CSP bypassed, so the prototype is
// judged inside the real page, next to the real header, side bar and tabs. It also records proto.webm, a few seconds
// of the page settling, for the motion.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const [out, route, waitFor = "main h1", protoFile] = process.argv.slice(2);
const URL = `http://127.0.0.1:8765/?token=page-test-token${route}`;

function readPrototype(file) {
  const text = fs.readFileSync(file, "utf8");
  const pick = (re) => (text.match(re) || [])[1] || "";
  return {
    css: pick(/<style id="proto-css">([\s\S]*?)<\/style>/),
    html: pick(/<template id="proto-html"[^>]*>([\s\S]*?)<\/template>/),
    js: pick(/<script id="proto-js">([\s\S]*?)<\/script>/),
    replace: pick(/<template id="proto-html"[^>]*data-replace="([^"]+)"/),
  };
}

async function inject(page, proto) {
  await page.evaluate(({ css, html, js, replace }) => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    const holder = document.createElement("div");
    holder.innerHTML = html;
    document.querySelector(replace).replaceWith(...holder.childNodes);
    if (js) (0, eval)(js);
  }, proto);
}

async function open(browser, scheme, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: scheme, ...options });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log("page error:", error.message));
  page.on("console", (message) => message.type() === "error" && console.log("console:", message.text()));
  await page.addInitScript((theme) => localStorage.setItem("aa-theme", theme), scheme);
  await page.goto(URL);
  await page.waitForSelector(waitFor, { timeout: 20000 });
  return { context, page };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const proto = protoFile ? readPrototype(protoFile) : null;
  const browser = await chromium.launch();
  for (const scheme of ["light", "dark"]) {
    const { context, page } = await open(browser, scheme, { bypassCSP: Boolean(proto) });
    if (proto) await inject(page, proto);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(out, `${proto ? "proto" : "page"}-${scheme}.png`), fullPage: true });
    await context.close();
  }
  if (proto) {
    const video = { dir: out, size: { width: 1440, height: 900 } };
    const { context, page } = await open(browser, "light", { bypassCSP: true, recordVideo: video });
    await inject(page, proto);
    await page.waitForTimeout(4000);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(1500);
    const recorded = await page.video().path();
    await context.close();
    fs.renameSync(recorded, path.join(out, "proto.webm"));
  }
  await browser.close();
})();
