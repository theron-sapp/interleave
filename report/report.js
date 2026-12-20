"use strict";
const el = id => document.getElementById(id);
const runs = JSON.parse(el("data").textContent);
const esc = v => String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const key = actions => JSON.stringify(actions.map(a => a.key));
const fails = n => Object.values(n.checks).includes(false);
const result = run => run.options.engine === "vm" ?
  ({failed:"VM finding", passed:"VM pass in bounds", inconclusive:"VM inconclusive"})[run.verdict] :
  run.replayCheck?.status === "stress-only" ? "Stress only" :
  ({failed: "Violation found", passed: "Passed in bounds", inconclusive: "Inconclusive"})[run.verdict];
const statusClass = run => ({failed: "bad", passed: "good", inconclusive: "warn"})[run.verdict];
const describe = a => !a ? "Mount" : a.kind === "resume" ? "Resume · " + a.label : a.kind === "reply" ? "Reply · " + a.label + " #" + a.job :
  a.kind === "click" ? "Click · " + a.label : a.detail + " · " + a.label;
const role = i => runs.length === 1 ? "Component" : i ? "Candidate" : "Original";
for (const run of runs) {
  run.byPath = new Map(run.nodes.map(n => [key(n.path), n]));
  run.children = run.nodes.map(() => []);
  for (const n of run.nodes) if (n.parent !== null) run.children[n.parent].push(n);
  run.failures = run.nodes.filter(fails);
}
let run, trace, step, timer;
const current = () => trace[step];
const end = () => trace.at(-1);

function selectRun(index) {
  stop();
  run = runs[index];
  drawSites();
  el("scope").value = String(index);
  el("scope").hidden = runs.length < 2;
  document.title = run.name + " · Interleave";
  el("title").textContent = run.name;
  el("verdict").textContent = result(run);
  el("verdict").className = "badge " + statusClass(run);
  const first = run.nodes[run.witness];
  const broken = first && Object.keys(first.checks).find(label => !first.checks[label]);
  el("subject").textContent = broken || Object.keys(run.rules)[1] || "Render and events succeed";
  el("numbers").innerHTML = [[run.nodes.length, "Histories"], [run.options.depth, "Max depth"],
    [run.failures.length, "Violations"]].map(([n, label], i) =>
      '<div><b class="' + (i === 2 && n ? "alert" : "") + '">' + n + "</b>" + label + "</div>").join("");
  const notes = [];
  const info = run.discovery;
  if (run.options.engine === "vm") {
    notes.push("VM only · " + info.compiler + " · " + info.searchMs + " ms. No browser ran. Results are unconfirmed.");
  } else if (info?.engine === "vm") {
    notes.push("Dual engine · " + info.compiler + " · " + info.searchMs + " ms discovery · " +
      info.confirmMs + " ms Chromium confirmation. Only the selected failure was independently replayed.");
  }
  if (info?.fallback) notes.push("Chromium search · " + info.fallback);
  if (run.options.journey) notes.push("Guided search. Input order is fixed and clicks and edits can interrupt ready awaits.");
  if (run.options.replay) notes.push("Trace replay. Other event orders were excluded.");
  if (run.truncated) notes.push("Node budget reached. Search incomplete.");
  if (run.missing.length) notes.push("Unreached goals — " + run.missing.join(", "));
  if (runs.length > 1 && JSON.stringify(runs[0].rules) !== JSON.stringify(runs[1].rules)) {
    notes.push("The two subjects declare different rules.");
  }
  el("notice").hidden = !notes.length;
  el("notice").textContent = notes.join(" ");
  el("node").innerHTML = run.nodes.map(n => '<option value="' + n.id + '">Node ' + n.id +
    (fails(n) ? " · failed" : "") + "</option>").join("");
  el("failure").disabled = !run.failures.length;
  el("foot").textContent = runs.map(r => r.file + " — " + result(r) + " · " + r.nodes.length +
    " histories · " + r.frontier + " extendable at depth " + r.options.depth).join("   /   ") +
    ".   TLA+ checks the recorded graph.";
  choose(run.nodes[run.witness ?? Object.keys(run.timing?.peers ?? {})[0] ?? run.nodes.length - 1]);
}

function drawSites() {
  el("awaitInfo").hidden = !run.awaits;
  if (!run.awaits) return;
  const reached = run.awaits.filter(s => s.reached);
  el("awaitCount").textContent = reached.length + " of " + run.awaits.length + " await sites reached · " +
    reached.filter(s => s.resumed).length + " resumed · " + reached.filter(s => s.interrupted).length + " interrupted by input";
  el("confirmation").textContent = run.replayCheck?.reason ??
    (run.options.engine === "vm" ? "VM simulation only. Recheck this case with a browser." :
      "Stress mode can insert events between microtasks. Confirm failures without injected pauses.");
  const sorted = [...run.awaits].sort((a,b) => Number(b.reached)-Number(a.reached));
  el("siteList").replaceChildren(...sorted.map(site => {
    const entry = document.createElement("button");
    const at = run.nodes.find(n => {
      const action = n.path.at(-1);
      return ["click","fill"].includes(action?.kind) &&
        run.nodes[n.parent].pending.some(p => p.site === site.id && (!site.heldInput || p.phase !== "waiting"));
    }) ?? run.nodes.find(n => n.path.at(-1)?.site === site.id) ?? run.nodes.find(n => n.pending.some(p => p.site === site.id));
    const label = site.heldInput ? "Input after settlement" : site.interrupted ? "Input while waiting" :
      site.resumed ? "Resumed" : site.reached ? "Waiting" : "Unreached";
    entry.disabled = !at;
    entry.innerHTML = "<strong>" + esc(site.owner) + " · " + label + (site.rejected ? " · rejected" : "") +
      "</strong><small>" + esc(site.id) + "</small>";
    entry.onclick = () => {el("sites").close();choose(at);};
    return entry;
  }));
}

function choose(node) {
  stop();
  trace = [];
  while (node) {
    trace.unshift(node);
    node = node.parent === null ? null : run.nodes[node.parent];
  }
  step = trace.length - 1;
  render();
}

function swap() {
  const peer = run.timing?.peers[end().id];
  if (peer !== undefined) return run.nodes[peer];
  const actions = [...end().path];
  for (let i = actions.length - 1; i > 0; i--) {
    if (actions[i].kind !== "reply" || actions[i - 1].kind !== "reply") continue;
    const alternate = actions.toSpliced(i - 1, 2, actions[i], actions[i - 1]);
    const match = run.byPath.get(key(alternate));
    if (match) return match;
  }
}

function drawTrace() {
  const count = trace.length;
  const inset = Math.min(9, 50 / count);
  const x = i => count === 1 ? 50 : inset + i * (100 - 2 * inset) / (count - 1);
  const timeline = el("timeline");
  timeline.style.setProperty("--inset", inset + "%");
  timeline.style.setProperty("--slot", Math.min(18, 100 / count) + "%");
  timeline.style.minWidth = count * (run.awaits ? 96 : 78) + "px";
  let lines = "";
  let events = "";
  trace.forEach((n, i) => {
    const a = n.path.at(-1);
    const state = i === step ? "selected" : i > step ? "future" : "visited";
    const color = fails(n) ? "#ff8197" : a?.job % 2 ? "#b2a4ff" : "#85e2d8";
    if (a && a.origin !== undefined) {
      const from = x(a.origin) * 10;
      const to = x(i) * 10;
      const top = Math.max(8, 79 - (i - a.origin) * 19 - (a.job % 2) * 14);
      lines += '<path fill="none" vector-effect="non-scaling-stroke" stroke-width="2" opacity="' +
        (i > step ? ".3" : ".95") + '" stroke="' + color + '" d="M' + from + ' 91 C' +
        from + " " + top + "," + from + " " + top + "," + (from + to) / 2 + " " + top +
        " S" + to + " " + top + "," + to + ' 91"/>';
      lines += '<path fill="' + color + '" d="M' + (to - 6) + ' 72h12l-6 9Z"/>';
    }
    const type = !a ? "Start" : a.kind === "resume" ? "Resume" : a.kind === "reply" ? "Reply #" + a.job : a.kind === "timer" ? "Timer" :
      a.kind === "click" ? "Click" : "Fill";
    events += '<button class="event ' + state + (fails(n) ? " failed" : "") +
      '" style="left:' + x(i) + '%" data-step="' + i + '" title="' + esc(describe(a)) +
      '" aria-pressed="' + (step === i) + '"><i>' + i + "</i><strong>" +
      esc(a?.site ? "Line " + a.site.split(":").at(-2) : a ? a.label || "Empty" : "Mount") + "</strong><small>" + type + "</small></button>";
  });
  timeline.innerHTML = '<svg viewBox="0 0 1000 100" preserveAspectRatio="none">' + lines + "</svg>" + events;
  const selected = timeline.querySelector(".selected");
  const rail = timeline.parentElement;
  if (rail.clientWidth < timeline.offsetWidth) rail.scrollLeft = selected.offsetLeft - rail.clientWidth / 2;
  const action = current().path.at(-1);
  const site = run.awaits?.find(s => s.id === action?.site);
  el("sourceLine").hidden = !site;
  if (site) el("sourceLine").textContent = site.owner + " · " + action.detail + " · " + site.id;
  el("event").textContent = current().error || (action?.kind === "reply" ?
    action.label + " · " + action.detail + " · requested at step " + action.origin : describe(action));
  el("step").textContent = step + " / " + (count - 1);
  el("phase").textContent = "Step " + step;
  el("snapshotHint").textContent = runs.length > 1 ? "Same history · step " + step : "Step " + step;
  el("swapOrder").hidden = !swap();
  el("swapLabel").textContent = run.timing?.peers[end().id] === undefined ? "Swap replies" : "Switch timing";
  el("back").disabled = !step;
  el("forward").disabled = step === count - 1;
  el("playTrace").disabled = count === 1;
  el("playTrace").innerHTML = timer ? '<svg><use href="#pause"/></svg>Pause' :
    '<svg><use href="#play"/></svg>' + (step === count - 1 ? "Replay" : "Play");
}

function drawMap() {
  const width = 320;
  const leafCount = run.children.filter(list => list.length === 0).length;
  const height = Math.max(120, 16 * leafCount + 12);
  const levels = Math.max(...run.nodes.map(n => n.path.length), 1);
  const path = new Set(trace.map(n => n.id));
  const points = [];
  let leaf = 0;
  for (const n of [...run.nodes].reverse()) {
    const children = run.children[n.id];
    const y = children.length ? (points[children[0].id].y + points[children.at(-1).id].y) / 2 :
      height - 6 - (leaf++ + .5) * (height - 12) / leafCount;
    points[n.id] = { x: 14 + (width - 28) * n.path.length / levels, y };
  }
  let edges = "", active = "", dots = "";
  for (const n of run.nodes) {
    const { x, y } = points[n.id];
    const selected = path.has(n.id);
    const color = fails(n) ? "#ef5269" : selected ? "#714eec" : "#bbc2d6";
    if (n.parent !== null) {
      const p = points[n.parent], mid = (p.x + x) / 2;
      const line = '<path fill="none" d="M' + p.x + " " + p.y + " C" + mid + " " + p.y +
        "," + mid + " " + y + "," + x + " " + y + '" stroke="' + (selected ? color : "#dce0ec") +
        '" stroke-width="' + (selected ? 2.5 : 1.4) + '"/>';
      if (selected) active += line;
      else edges += line;
    }
    const title = "Node " + n.id + " · " + describe(n.path.at(-1)) + (fails(n) ? " · failed" : "");
    dots += '<g role="button" tabindex="0" data-node="' + n.id + '" aria-label="' + esc(title) +
      '" transform="translate(' + x + " " + y + ')"><title>' + esc(title) + "</title>" +
      '<circle r="9" fill="' + (current() === n ? color : "transparent") +
      '" fill-opacity=".2"/><circle r="' + (selected || fails(n) ? 5.6 : 3.8) + '" fill="' +
      color + '" stroke="white" stroke-width="1.3"/></g>';
  }
  el("tree").innerHTML = '<svg viewBox="0 0 ' + width + " " + height + '">' + edges + active + dots + "</svg>";
  el("node").value = String(current().id);
}

function drawScreen(subject, index) {
  const node = subject.byPath.get(key(current().path));
  const body = '<article class="card screen"><div class="row"><h3 title="' + esc(subject.file) + '">' + role(index) + "</h3>";
  if (!node) return body + '</div><p class="empty">This history was not recorded.</p></article>';
  const failed = fails(node);
  const badge = failed ? '<span class="badge bad">Failed</span>' : '<span class="badge good">Passed</span>';
  const other = runs[1 - index]?.byPath.get(key(current().path));
  const fields = Object.entries(node.state).map(([name, value]) => {
    const changed = other && other.state[name] !== value;
    const wrong = Object.entries(subject.rules).some(([rule, m]) => m?.actual === name && !node.checks[rule]);
    const tone = wrong ? "wrong" : changed ? (failed ? "changed" : "right") : "";
    return "<div><span>" + esc(name) + '</span><b class="' + tone + '">' + esc(value ?? "—") + "</b></div>";
  }).join("");
  const image = subject.images[node.image];
  const capture = image ? '<div class="capture"><img alt="' + role(index) + " at step " + step +
    '" src="' + image + '"></div>' : '<p class="empty">State recorded without an image.</p>';
  return body + badge + '</div>' + capture + '<div class="fields">' +
    (node.error ? esc(node.error) : fields) + "</div></article>";
}

function render() {
  drawTrace();
  drawMap();
  el("screens").innerHTML = runs.map(drawScreen).join("");
  el("checks").innerHTML = Object.entries(current().checks).reverse().map(([name, ok]) =>
    '<div class="' + (ok ? "" : "failed") + '"><i>' + (ok ? "✓" : "×") + "</i>" + esc(name) + "</div>").join("");
  el("nPending").textContent = current().pending.length + " pending";
  const peer = run.nodes[run.timing?.peers[current().id]];
  el("alternate").hidden = !peer;
  if (peer) el("alternate").textContent = "Other timing · " + peer.path.map(describe).join(" → ") +
    " · " + Object.values(peer.state).join(" · ");
  const buttons = run.children[current().id].map(n => {
    const action = n.path.at(-1);
    return '<button data-node="' + n.id + '"><span>' + esc(describe(action)) + "</span><small>" +
      (action.kind === "reply" ? esc(action.detail) : "Node " + n.id) + "</small></button>";
  });
  const next = current().choices.length;
  if (buttons.length < next) buttons.push('<p class="empty">Outside the recorded search — ' +
    esc(current().choices.filter(a => !run.children[current().id].some(c => c.path.at(-1).key === a.key)).map(describe).join(", ")) + ".</p>");
  el("choices").innerHTML = buttons.join("") || '<p class="empty">No enabled events.</p>';
}

function stop() {
  clearInterval(timer);
  timer = undefined;
}
function seek(index) {
  stop();
  step = Math.max(0, Math.min(index, trace.length - 1));
  render();
}
function play() {
  if (timer) return seek(step);
  if (trace.length === 1) return;
  if (step === trace.length - 1) step = 0;
  timer = setInterval(() => {
    step++;
    if (step === trace.length - 1) stop();
    render();
  }, 1100);
  render();
}

el("scope").innerHTML = runs.map((r, i) => '<option value="' + i + '">' + role(i) + "</option>").join("");
el("scope").onchange = event => selectRun(Number(event.target.value));
el("node").onchange = event => choose(run.nodes[Number(event.target.value)]);
el("playTrace").onclick = play;
el("back").onclick = () => seek(step - 1);
el("forward").onclick = () => seek(step + 1);
el("swapOrder").onclick = () => choose(swap());
el("failure").onclick = () => choose(run.failures.find(n => n.id > current().id) ?? run.failures[0]);
document.addEventListener("click", event => {
  const target = event.target.closest("[data-step],[data-node]");
  if (!target) return;
  if (target.hasAttribute("data-step")) seek(Number(target.dataset.step));
  else choose(run.nodes[Number(target.dataset.node)]);
});
document.addEventListener("keydown", event => {
  if (el("spec").open || el("sites").open || event.target.tagName === "SELECT" || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === "ArrowLeft") seek(step - 1);
  if (event.key === "ArrowRight") seek(step + 1);
  if (event.key === "Enter" && event.target.hasAttribute("data-node")) choose(run.nodes[Number(event.target.dataset.node)]);
  if (event.code === "Space" && event.target === document.body) { event.preventDefault(); play(); }
});
el("openSites").onclick = () => { stop(); render(); el("sites").showModal(); };
el("closeSites").onclick = () => el("sites").close();
el("model").onclick = () => {
  stop();
  render();
  el("modelInfo").textContent = run.file + " · tla-ts exit " + run.proof.status +
    ". Each node is a replayed history. Matching and timing rules compare encoded values. Other rules record predicate results.";
  el("codeText").textContent = [run.proof.spec, run.proof.cfg, JSON.stringify(run.proof.legend, null, 2)].join("\n");
  el("spec").showModal();
};
el("close").onclick = () => el("spec").close();
el("downloadTrace").onclick = () => {
  const other = run.nodes[run.timing?.peers[current().id]];
  const data = JSON.stringify({ version: 1, actions: current().path.map(a => a.key),
    otherTiming: other?.path.map(a => a.key), awaits: run.options.awaits || undefined, awaitRoot: run.options.awaitRoot }, null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  link.download = "trace-" + current().id + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
selectRun(0);
