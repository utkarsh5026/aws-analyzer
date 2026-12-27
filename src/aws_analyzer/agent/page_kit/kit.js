/* What the pieces of a page do (page_kit): a column says its numbers, a cause shows its fix, a walkthrough steps,
   code copies. Everything is already in the page; without this script it shows all at once. */
(() => {
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];

  for (const chart of all(".aa-chart")) {
    const line = chart.querySelector(".aa-says");
    const atRest = line.textContent;
    for (const column of all("[data-aa-says]", chart)) {
      const say = () => { line.textContent = column.dataset.aaSays; };
      const rest = () => { line.textContent = atRest; };
      column.addEventListener("pointerenter", say);
      column.addEventListener("focus", say);
      column.addEventListener("click", say);
      column.addEventListener("pointerleave", rest);
      column.addEventListener("blur", rest);
    }
  }

  for (const box of all("[data-aa-causes]")) {
    const picks = all("[data-aa-cause]", box);
    const fixes = all("[data-aa-fix]", box);
    const show = (at) => {
      picks.forEach((pick, index) => pick.setAttribute("aria-pressed", String(index === at)));
      fixes.forEach((fix, index) => { fix.hidden = index !== at; });
    };
    box.classList.add("aa-live");
    picks.forEach((pick, index) => pick.addEventListener("click", () => show(index)));
    show(0);
  }

  for (const walk of all("[data-aa-walk]")) {
    const paths = all(".aa-path", walk);
    const switches = all("[data-aa-path]", walk);
    const [back, next] = [walk.querySelector("[data-aa-back]"), walk.querySelector("[data-aa-next]")];
    let path = 0;
    let step = 0;
    const draw = () => {
      paths.forEach((each, index) => { each.hidden = index !== path; });
      switches.forEach((each, index) => each.setAttribute("aria-pressed", String(index === path)));
      const steps = all(".aa-steps li", paths[path]);
      const now = steps[step];
      const at = Number(now.dataset.at);
      steps.forEach((each, index) => each.classList.toggle("aa-on", index === step));
      all(".aa-stage li", paths[path]).forEach((stop, index) => stop.classList.toggle("aa-on", index === at));
      const token = paths[path].querySelector(".aa-token");
      token.dataset.thing = token.textContent;
      token.style.translate = `${at * 100}% 0`;
      token.classList.toggle("ok", now.classList.contains("ok"));
      walk.querySelector(".aa-where").textContent = `Step ${step + 1} of ${steps.length}`;
      back.disabled = step === 0;
      next.textContent = step === steps.length - 1 ? "Start again" : "Next";
    };
    const move = (by) => {
      const count = all(".aa-steps li", paths[path]).length;
      step = (step + by + count) % count;
      draw();
    };
    walk.classList.add("aa-live");
    back.addEventListener("click", () => move(-1));
    next.addEventListener("click", () => move(1));
    switches.forEach((each, index) => each.addEventListener("click", () => { path = index; step = 0; draw(); }));
    draw();
  }

  const selectText = (node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  };
  const copy = (node) => {
    selectText(node);
    if (document.execCommand("copy")) return Promise.resolve();
    return navigator.clipboard ? navigator.clipboard.writeText(node.textContent) : Promise.reject(new Error("no clipboard"));
  };
  for (const button of all("[data-aa-copy]")) {
    const label = button.textContent;
    button.addEventListener("click", () => {
      copy(button.parentElement.querySelector("code"))
        .then(() => { button.textContent = "Copied"; }, () => { button.textContent = "Selected: Ctrl+C"; })
        .then(() => setTimeout(() => { button.textContent = label; }, 1600));
    });
  }
})();
