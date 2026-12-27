/* What the pieces of a page do (page_kit): a column says its numbers, a cause shows its fix, a walkthrough steps,
   a note lights its lines, code copies, and the app's Design
   button restyles it all. Everything is already in the page; without this script it shows all at once. */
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

  for (const read of all("[data-aa-read]")) {
    const notes = all(".aa-notes li", read);
    const lines = all(".aa-ln", read);
    const [back, next] = [read.querySelector("[data-aa-back]"), read.querySelector("[data-aa-next]")];
    let now = 0;
    const show = (at) => {
      now = (at + notes.length) % notes.length;
      const { from, to } = notes[now].firstElementChild.dataset;
      notes.forEach((note, index) => {
        note.classList.toggle("aa-on", index === now);
        note.firstElementChild.setAttribute("aria-pressed", String(index === now));
      });
      for (const line of lines) {
        line.classList.toggle("aa-lit", Number(line.dataset.n) >= Number(from) && Number(line.dataset.n) <= Number(to));
      }
      read.querySelector(".aa-where").textContent = `Step ${now + 1} of ${notes.length}`;
      back.disabled = now === 0;
      next.textContent = now === notes.length - 1 ? "Start again" : "Next";
    };
    read.classList.add("aa-live");
    notes.forEach((note, index) => note.firstElementChild.addEventListener("click", () => show(index)));
    back.addEventListener("click", () => show(now - 1));
    next.addEventListener("click", () => show(now + 1));
    show(Math.max(0, notes.findIndex((note) => note.classList.contains("bad"))));
  }

  const TALLEST = 40;
  const THINNEST = 1.5;
  for (const map of all("[data-aa-map]")) {
    const svg = map.querySelector("svg");
    const things = new Map(all("[data-aa-thing]", map).map((thing) => [thing.dataset.aaThing, thing]));
    const links = all(".aa-links li", map).map((line) => (
      { line, from: line.dataset.from, to: line.dataset.to, amount: Number(line.dataset.amount) }));
    const total = (name, side) => links.reduce((sum, link) => sum + (link[side] === name ? link.amount : 0), 0);
    const most = Math.max(...[...things.keys()].flatMap((name) => [total(name, "from"), total(name, "to")]));
    const wide = (link) => (most ? Math.max(THINNEST, (link.amount / most) * TALLEST) : 2);
    let picked = "";
    const middle = (name) => { const box = things.get(name).getBoundingClientRect(); return box.top + box.height / 2; };
    const ends = (side, other) => {
      const places = new Map();
      for (const name of things.keys()) {
        const mine = links.filter((link) => link[side] === name).sort((a, b) => middle(a[other]) - middle(b[other]));
        const tall = mine.reduce((sum, link) => sum + wide(link) + 2, -2);
        let at = middle(name) - tall / 2;
        for (const link of mine) { places.set(link, at + wide(link) / 2); at += wide(link) + 2; }
      }
      return places;
    };
    const draw = () => {
      const box = svg.getBoundingClientRect();
      if (!box.width) return;
      const [starts, stops] = [ends("from", "to"), ends("to", "from")];
      svg.setAttribute("viewBox", `0 0 ${box.width} ${box.height}`);
      svg.replaceChildren(...links.map((link) => {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        const [x1, x2] = [things.get(link.from).getBoundingClientRect().right - box.left,
          things.get(link.to).getBoundingClientRect().left - box.left];
        const [y1, y2, mid] = [starts.get(link) - box.top, stops.get(link) - box.top, (x1 + x2) / 2];
        path.setAttribute("d", `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
        path.setAttribute("stroke-width", wide(link).toFixed(1));
        path.setAttribute("class", link.line.className.replace("aa-on", ""));
        path.classList.toggle("aa-wide", most > 0 && link.amount / most >= .5);
        path.classList.toggle("aa-dim", picked !== "" && link.from !== picked && link.to !== picked);
        return path;
      }));
    };
    const pick = (name) => {
      picked = name === picked ? "" : name;
      const mine = links.filter((link) => link.from === picked || link.to === picked);
      const near = new Set([picked, ...mine.flatMap((link) => [link.from, link.to])]);
      links.forEach((link) => link.line.classList.toggle("aa-on", mine.includes(link)));
      things.forEach((thing, each) => {
        thing.setAttribute("aria-pressed", String(each === picked));
        thing.classList.toggle("aa-dim", picked !== "" && !near.has(each));
      });
      draw();
    };
    map.classList.add("aa-live");
    things.forEach((thing, name) => thing.addEventListener("click", () => pick(name)));
    new ResizeObserver(draw).observe(map);
    document.fonts.addEventListener("loadingdone", draw);
    addEventListener("aa-restyled", draw);
  }

  const usd = (amount) => `$${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const cents = (amount) => Math.round(amount * 100) / 100;
  const sizeText = (mb) => {
    const kb = mb * 1024;
    if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
  };
  for (const calc of all("[data-aa-calc]")) {
    const { uses, calls: callStops, logs: logStops } = JSON.parse(calc.dataset.aaCalc);
    const sliders = Object.fromEntries(all("[data-aa-slider]", calc).map((each) => [each.dataset.aaSlider, each]));
    const switches = all("[data-aa-use]", calc);
    const tries = all(".aa-tries", calc);
    const sum = calc.querySelector(".aa-calc-sum");
    const asNow = (use) => ({ calls: 1, logs: 1, memory: use.memory });
    const picked = uses.map(asNow);
    let shown = 0;
    const costOf = (use, { calls, logs, memory }) => {
      const compute = use.seconds * (use.memory / 1024) * use.prices.million_gb_seconds / 1e6;
      const requests = use.calls * use.prices.million_calls / 1e6;
      const more = memory / use.memory;
      return { running: cents(cents(calls * compute * more) + cents(calls * requests) + calls * use.tmp + use.ready * more),
        logs: cents(calls * logs * (use.logged ?? 0) / 1024 * use.prices.log_gb), kept: cents(use.kept) };
    };
    const totals = (choices) => {
      const parts = { running: 0, logs: 0, kept: 0 };
      uses.forEach((use, at) => { for (const [key, cost] of Object.entries(costOf(use, choices[at]))) parts[key] += cost; });
      return { parts, total: cents(parts.running + parts.logs + parts.kept) };
    };
    const now = totals(uses.map(asNow)).total;
    const words = (use, { calls, logs, memory }) => ({
      calls: `${Math.round(use.calls * calls).toLocaleString("en-US")} a month${calls === 1 ? ", as now" : ""}`,
      logs: logs === 0 ? "nothing" : `${sizeText((use.logged ?? 0) / use.calls * logs)}${logs === 1 ? ", as now" : ""}`,
      memory: `${memory.toLocaleString("en-US")} MB${memory === use.memory ? ", as now" : ""}`,
    });
    const drawSliders = (use, choice) => {
      const stops = { calls: callStops, logs: logStops, memory: use.sizes };
      const said = words(use, choice);
      for (const [key, slider] of Object.entries(sliders)) {
        slider.max = stops[key].length - 1;
        slider.value = stops[key].indexOf(choice[key]);
        slider.setAttribute("aria-valuetext", said[key]);
        slider.previousElementSibling.textContent = said[key];
      }
      sliders.logs.parentElement.hidden = !use.logged;
    };
    const drawSum = () => {
      const { parts, total } = totals(picked);
      const change = cents(total - now);
      const line = sum.querySelector("em");
      sum.querySelector("strong").textContent = usd(total);
      line.textContent = change === 0 ? "what it costs now" : `${usd(Math.abs(change))} ${change < 0 ? "less" : "more"} than now`;
      line.className = change < 0 ? "ok" : change > 0 ? "bad" : "";
      all(".aa-calc-bar i", sum).forEach((bar, at) => { bar.style.flexGrow = Object.values(parts)[at]; });
      for (const part of all("[data-aa-part]", sum)) part.querySelector("b").textContent = usd(parts[part.dataset.aaPart]);
    };
    const draw = () => {
      const [use, choice] = [uses[shown], picked[shown]];
      drawSliders(use, choice);
      drawSum();
      switches.forEach((each, at) => each.setAttribute("aria-pressed", String(at === shown)));
      tries.forEach((group, at) => { group.hidden = at !== shown; });
      all("button", tries[shown]).forEach((button, at) => {
        const wanted = tryOf(use, at);
        button.setAttribute("aria-pressed", String(Object.keys(wanted).every((key) => wanted[key] === choice[key])));
      });
    };
    const tryOf = (use, at) => {
      const { memory_mb: memory = use.memory, ...rest } = use.tries[at];
      return { ...asNow(use), ...rest, memory };
    };
    calc.classList.add("aa-live");
    switches.forEach((each, at) => each.addEventListener("click", () => { shown = at; draw(); }));
    tries.forEach((group) => all("button", group).forEach((button, at) => button.addEventListener("click", () => {
      picked[shown] = tryOf(uses[shown], at);
      draw();
    })));
    for (const [key, slider] of Object.entries(sliders)) {
      slider.addEventListener("input", () => {
        const stops = { calls: callStops, logs: logStops, memory: uses[shown].sizes }[key];
        picked[shown] = { ...picked[shown], [key]: stops[Number(slider.value)] };
        draw();
      });
    }
    draw();
  }

  addEventListener("message", (event) => {
    if (parent === window || event.source !== parent || event.data?.kind !== "aa-design") return;
    const root = document.documentElement;
    root.toggleAttribute("data-aa-style", event.data.style !== "ember");
    if (event.data.style !== "ember") root.dataset.aaStyle = event.data.style;
    root.toggleAttribute("data-aa-accent", event.data.accent !== "");
    root.style.setProperty("--aa-accent-picked", event.data.accent);
    dispatchEvent(new Event("aa-restyled"));
  });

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
  const copyHidden = (text) => {
    const box = document.createElement("pre");
    box.textContent = text;
    box.style.cssText = "position:fixed;left:-9999px";
    document.body.append(box);
    return copy(box).finally(() => box.remove());
  };
  for (const button of all("[data-aa-copy-new]")) {
    const label = button.textContent;
    button.addEventListener("click", () => {
      copyHidden(button.closest("figure").querySelector("template").content.textContent)
        .then(() => { button.textContent = "Copied"; }, () => { button.textContent = "Couldn't copy"; })
        .then(() => setTimeout(() => { button.textContent = label; }, 1600));
    });
  }
  for (const button of all("[data-aa-copy]")) {
    const label = button.textContent;
    button.addEventListener("click", () => {
      copy(button.parentElement.querySelector("code"))
        .then(() => { button.textContent = "Copied"; }, () => { button.textContent = "Selected: Ctrl+C"; })
        .then(() => setTimeout(() => { button.textContent = label; }, 1600));
    });
  }
})();
