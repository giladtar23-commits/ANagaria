// Designer controller. One configuration state (the server's latest view) drives panel, price, 3D and Noa (FR-09).
import { api, auth, guest } from "./api.js";
import { createChat } from "./chat.js";
import { renderPrice, renderStep, STEPS } from "./panel.js";
import { announce, authModal, esc, LOGO, modal, money, mountA11y, specRows, specTable, toast } from "./ui.js";
import { STAGES } from "./assembly.js";
import { Viewer } from "./viewer3d.js";

const params = new URLSearchParams(location.search);
const $ = (sel) => document.querySelector(sel);
const orderMode = auth.user?.role === "admin" && params.get("order") ? Number(params.get("order")) : null;

let S = { view: null, options: null, step: Number(params.get("step")) || 1, visited: new Set([1]), selected: null,
          mode: "wood", doorsOpen: true, explode: false, order: null, materials: {} };
const set = (patch) => { S = { ...S, ...patch }; render(); };

let viewer, chat, queue = Promise.resolve();

// ---------- server state ----------

function change(op, args) {
  // Serialize edits so each one is applied on top of the version the previous one produced.
  queue = queue.then(async () => {
    try {
      const view = await api(`/configurations/${S.view.id}`, { method: "PATCH", configId: S.view.id,
        body: { expected_version: S.view.version, op, args } });
      set({ view });
    } catch (err) {
      toast(err.message);
      if (err.status === 409) await reload();
      else render();  // restore inputs to the server's values
    }
  });
  return queue;
}

async function reload() {
  try { set({ view: await api(`/configurations/${S.view.id}`, { configId: S.view.id }) }); } catch (err) { toast(err.message); }
}

async function start() {
  const options = await api("/catalog/options");
  let view;
  if (params.get("id")) {
    view = await api(`/configurations/${params.get("id")}`, { configId: params.get("id") });
  } else {
    const model = params.get("model");
    view = await api("/configurations", { method: "POST",
      body: model ? { model_id: Number(model) } : { category: params.get("category") === "walkin" ? "walkin" : "wardrobe" } });
    if (view.guest_token) guest.set(view.id, view.guest_token);
    const next = new URLSearchParams({ id: view.id });
    if (params.get("step")) next.set("step", params.get("step"));
    history.replaceState(null, "", `?${next}`);
  }
  const visited = new Set(view.version > 1 || params.get("step") ? [1, 2, 3, 4] : [1]);
  viewer = new Viewer($(".stage"), {
    onCellClick: (cell) => set({ selected: cell, step: 2, visited: new Set([...S.visited, 2]) }),
    // A door clicked in the 3D view opens or shuts on its own; the toolbar button follows.
    onDoorsChange: (anyOpen, opened) => {
      S = { ...S, doorsOpen: anyOpen };
      $("#doors-btn").textContent = anyOpen ? "סגירת דלתות" : "פתיחת דלתות";
      announce(opened ? "הדלת נפתחה" : "הדלת נסגרה");
    },
  });
  viewer.setMaterials(options.materials);
  S = { ...S, options, view, visited, materials: Object.fromEntries(options.materials.map((m) => [m.code, m.name])) };
  chat = createChat($("#chat"), {
    getConfig: () => S.view, beforeSend: () => queue, onConfig: (view) => set({ view }), reload,
    selected: () => S.selected, suggestions,
  });
  render();
}

// ---------- rendering ----------

function suggestions() {
  const list = [];
  if (S.view?.issues.length) list.push("תתקני את הבעיה");
  if (S.selected) list.push("תוסיפי 2 מגירות בתא שנבחר");
  list.push(S.view?.data.material === "walnut" ? "תחליפי לאלון טבעי" : "תחליפי לעץ אגוז", "כמה זה עולה ולמה?");
  return list;
}

// Re-rendering replaces the panel's buttons, so remember which control had focus and put focus back on its twin.
const FOCUS_ATTRS = ["data-act", "data-v", "data-field", "data-delta", "data-wall", "data-cell", "data-step", "data-fix"];
function focusKey(el) {
  if (!el || el === document.body || !el.closest("#panel, #price, #stepper, #issues")) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const attrs = FOCUS_ATTRS.filter((a) => el.hasAttribute(a));
  return attrs.length ? attrs.map((a) => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join("") : null;
}
function restoreFocus(key) {
  if (!key || (document.activeElement && document.activeElement !== document.body)) return;
  const target = document.querySelector(key);
  if (target && !target.disabled) return target.focus();
  const heading = $("#panel h1");  // the control is gone or disabled: land on the step heading, not the page top
  if (heading) { heading.tabIndex = -1; heading.focus(); }
}

let lastTotal;
function announcePrice(quote) {
  const total = quote.available ? quote.total : null;
  if (lastTotal !== undefined && total !== lastTotal) announce(total == null ? "אין מחיר לעיצוב הזה" : `המחיר עודכן: ${money(total, quote.currency)}`);
  lastTotal = total;
}

function describe(view) {
  const issues = view.issues.length ? `<p><strong>${view.issues.length} בעיות לתיקון:</strong> ${view.issues.map((i) => esc(i.message)).join(" · ")}</p>` : "";
  $("#describe-body").innerHTML = specTable(specRows(view.data, S.materials)) + issues;
}

function render() {
  if (!S.view) return;
  const focus = focusKey(document.activeElement);
  const { view, step } = S;
  const locked = view.locked && !orderMode;
  $("#logo").innerHTML = LOGO;
  $("#stepper").innerHTML = STEPS.map((name, i) => {
    const n = i + 1, done = S.visited.has(n) && n !== step;
    return `<button type="button" data-step="${n}" ${n === step ? 'aria-current="step"' : ""} ${S.visited.has(n) ? "" : "disabled"}>
      <span class="n">${done ? "✓" : n}</span>${name}</button>`;
  }).join("");
  $("#save-state").textContent = orderMode ? `מצב נגר · הזמנה ${orderMode}` : view.locked ? "נשלח לבדיקה" : view.saved ? "נשמר באזור האישי" : "טיוטה, לא שמורה";
  $("#head-actions").innerHTML = orderMode ? `<a class="btn sm" href="admin.html?order=${orderMode}">חזרה להזמנה</a>`
    : view.locked ? `<a class="btn sm" href="account.html">לאזור האישי</a>` : `<button class="btn sm" data-act="save">שמירה</button>`;

  const quote = view.quote;
  $("#panel").innerHTML = renderStep(step, { data: view.data, c: S.options.constraints, options: S.options, selected: S.selected,
    issues: view.issues, quote, materials: S.materials, locked, admin: auth.user?.role === "admin", orderMode, order: S.order });
  $("#price").innerHTML = renderPrice(quote, step);
  $("#issues").innerHTML = view.issues.map((iss, i) => `<div class="issue-card"><p><strong>לא ניתן לייצר כך:</strong> ${esc(iss.message)}</p>
      ${iss.fix && !locked ? `<button class="btn primary sm" data-fix="${i}">${esc(iss.fix.label)}</button>` : ""}</div>`).join("");
  document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === S.mode)));
  $("#doors-btn").textContent = S.doorsOpen ? "סגירת דלתות" : "פתיחת דלתות";
  viewer.update(view.data, S.options.constraints, { selected: S.selected, mode: S.mode, doorsOpen: S.doorsOpen,
    badCells: view.issues.filter((i) => i.cell != null).map((i) => [i.wall, i.cell]) });
  describe(view);
  announcePrice(quote);
  chat.refresh();
  restoreFocus(focus);
}

// ---------- actions ----------

const cellOf = () => S.selected && S.view.data.walls[S.selected.wall]?.cells[S.selected.cell];
const goStep = (n) => { set({ step: n, visited: new Set([...S.visited, n]) }); announce(`שלב ${n} מתוך 4: ${STEPS[n - 1]}`); };

async function ensureUser(reason) {
  return auth.user || (await authModal(reason));
}

async function save() {
  if (!(await ensureUser("save"))) return;
  await queue;
  try {
    set({ view: await api(`/configurations/${S.view.id}/save`, { method: "POST", configId: S.view.id }) });
    guest.drop(S.view.id);
    toast("העיצוב נשמר באזור האישי");
  } catch (err) { toast(err.message); }
}

async function submit() {
  if (!(await ensureUser("submit"))) return;
  await queue;
  try {
    const order = await api(`/configurations/${S.view.id}/submit`, { method: "POST", configId: S.view.id });
    guest.drop(S.view.id);
    S = { ...S, order };
    await reload();
  } catch (err) {
    toast(err.message);
    await reload();
  }
}

async function revise() {
  await queue;
  try {
    await api(`/admin/orders/${orderMode}/revision`, { method: "POST", body: { notes: $("#rev-note")?.value || "" } });
    location.href = `admin.html?order=${orderMode}`;
  } catch (err) { toast(err.message); }
}

async function saveToCatalog() {
  await queue;
  const result = await modal(`<h2>שמירה כדגם בקטלוג</h2><form>
      <div class="field"><label for="m-title">שם הדגם</label><input id="m-title" name="title" required minlength="2"></div>
      <div class="field"><label for="m-desc">תיאור</label><textarea id="m-desc" name="description" rows="2"></textarea></div>
      <div class="field"><label for="m-price">מחיר קבוע (ריק = מחיר מחושב)</label><input id="m-price" name="price" type="number" min="0" dir="ltr"></div>
      <div style="display:flex;gap:10px"><button class="btn primary">שמירה</button><button class="btn" type="button" data-cancel>ביטול</button></div></form>`,
  (el, close) => {
    el.querySelector("[data-cancel]").onclick = () => close(null);
    el.querySelector("form").onsubmit = (e) => { e.preventDefault(); close(Object.fromEntries(new FormData(e.target))); };
  });
  if (!result) return;
  try {
    await api("/admin/catalog/models", { method: "POST", body: { config_id: S.view.id, title: result.title,
      description: result.description, fixed_price: result.price === "" ? null : Number(result.price) } });
    toast("הדגם נוסף לקטלוג");
  } catch (err) { toast(err.message); }
}

function onDimension(input) {
  const field = input.closest(".field");
  const [lo, hi] = [Number(input.min), Number(input.max)];
  const v = Number(input.value);
  const ok = input.value !== "" && Number.isFinite(v) && v >= lo && v <= hi;
  field.classList.toggle("err", !ok);
  input.setAttribute("aria-invalid", String(!ok));
  if (!ok) return;  // the 3D keeps the last valid value until the field is fixed
  change("set_dimensions", { [input.dataset.dim]: Math.round(v * 10), wall: Number(input.dataset.wall) });
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act], [data-step], [data-fix], [data-mode]");
  if (!t || t.disabled || !S.view) return;
  if (t.dataset.step) return goStep(Number(t.dataset.step));
  if (t.dataset.fix) { const fix = S.view.issues[Number(t.dataset.fix)]?.fix; return fix && change(fix.op, fix.args); }
  if (t.dataset.mode) { set({ mode: t.dataset.mode }); return; }
  const v = t.dataset.v, cell = cellOf();
  switch (t.dataset.act) {
    case "category": return change("set_category", { category: v, walls: v === "walkin" ? 2 : 1 });
    case "walls": return change("set_category", { category: "walkin", walls: Number(v) });
    case "template": return change("apply_template", { name: v });
    case "cell": return set({ selected: { wall: Number(t.dataset.wall), cell: Number(t.dataset.cell) } });
    case "kind": return cell && change("update_cell", { ...S.selected, kind: v });
    case "count": return cell && change("update_cell", { ...S.selected, [t.dataset.field]: cell[t.dataset.field] + Number(t.dataset.delta) });
    case "material": return change("set_appearance", { material: v });
    case "doors": return change("set_appearance", { doors: v });
    case "handle": return change("set_appearance", { handle: v });
    case "prev": return goStep(Math.max(1, S.step - 1));
    case "next": return goStep(Math.min(4, S.step + 1));
    case "save": return save();
    case "submit": return submit();
    case "revise": return revise();
    case "catalog-save": return saveToCatalog();
    case "journey": return startShow("journey", t);
    case "demo-buy": return demoBuy(t);
  }
});

document.addEventListener("change", (e) => {
  if (e.target.matches("[data-dim]")) onDimension(e.target);
  if (e.target.matches('[data-act="mirror"]')) change("set_appearance", { mirror: e.target.checked });
});

$("#doors-btn").addEventListener("click", () => { S = { ...S, doorsOpen: !S.doorsOpen }; viewer.setDoors(S.doorsOpen); render(); });
$("#fit-btn").addEventListener("click", () => viewer.fit());

// Two shows in the 3D view share one step bar: "how it's built" (task 4: the wardrobe builds itself in the
// workshop) and "how it gets to you" (taken apart, packed and driven to the customer's door).
const ORDER = STAGES.join(", ");
const SHOWS = {
  build: { where: "הנגריה · שולחן ההרכבה", label: "הרכבה בנגריה", done: "הארון מוכן. אפשר לסובב אותו, לצפות שוב או לצאת.",
           doneSay: "הארון הורכב במלואו.", exitSay: "יצאתם מהנגריה. הארון מוצג במלואו.",
           paused: "ההרכבה מושהית", resumed: "ההרכבה ממשיכה" },
  journey: { where: "הנגריה · משלוח עד הבית", label: "המסע של הארון אליכם", done: "הארון אצלכם. אפשר לצפות שוב או לחזור לעיצוב.",
             doneSay: "הקרטון נמסר עד הדלת.", exitSay: "חזרתם לעיצוב. הארון מוצג במלואו.",
             paused: "המסע מושהה", resumed: "המסע ממשיך" },
};
let captionTimer, show = null, opener = null, lastIndex = -1, fullByBuild = false, quietFull = false;
function caption(text, hideAfter = 0) {
  const el = $("#build-caption");
  clearTimeout(captionTimer);
  el.textContent = text;
  el.hidden = !text;
  if (hideAfter) captionTimer = setTimeout(() => { el.hidden = true; }, hideAfter);
}
function onBuildStep(step) {
  const bar = $("#build-bar"), info = SHOWS[show || "build"];
  if (!step) {  // the show ended
    const wasOn = show !== null;
    show = null;
    lastIndex = -1;
    bar.hidden = true;
    $("#describe").hidden = false;
    $("#build-btn").textContent = "איך זה נבנה";
    $("#build-btn").setAttribute("aria-expanded", "false");
    // Focus goes back to the button that started the show. The panel may have been redrawn meanwhile, so find
    // the same button again by what it does; and only after full screen has closed, which moves focus itself.
    const refocus = () => {
      if (!wasOn) return;
      const back = opener?.isConnected ? opener : opener?.dataset.act && $(`[data-act="${opener.dataset.act}"]`);
      (back || $("#build-btn")).focus();
    };
    if (wasOn) announce(info.exitSay);
    if (fullByBuild && document.fullscreenElement) {
      quietFull = true;
      document.exitFullscreen().then(() => requestAnimationFrame(refocus), refocus);
    } else refocus();
    fullByBuild = false;
    return;
  }
  bar.hidden = false;
  bar.setAttribute("aria-label", info.label);
  $("#build-where").textContent = info.where;
  $("#describe").hidden = true;  // the step bar takes its place; the steps are announced instead
  $("#build-steps").innerHTML = step.names.map((n, i) => {
    const current = i === step.index && !step.done;
    return `<li${current ? ' aria-current="step"' : ""} class="${i < step.index || step.done ? "done" : ""}"><span class="n">${i + 1}</span>${esc(n)}</li>`;
  }).join("");
  $("#build-title").textContent = step.done ? info.done : step.title;
  const pause = $("#build-pause");
  pause.hidden = step.done;
  pause.textContent = step.paused ? "המשך" : "השהיה";
  if (step.done) announce(info.doneSay);
  else if (step.index !== lastIndex) announce(`שלב ${step.index + 1} מתוך ${step.count}: ${step.name}. ${step.title}.`);
  else announce(step.paused ? info.paused : info.resumed);
  lastIndex = step.done ? -1 : step.index;
}

/** Starts a show from the button `from` (focus returns there at the end). Full screen, asked for in the click. */
async function startShow(kind, from) {
  if (!viewer) return;
  if (viewer.assembling) viewer.finishAssembly();
  if (S.explode) setExplode(false);
  if (!document.fullscreenElement && !matchMedia("(prefers-reduced-motion: reduce)").matches
      && !document.documentElement.classList.contains("a11y-calm")) {
    fullByBuild = quietFull = true;  // the show's own full screen: the steps are announced instead
    $(".stage").requestFullscreen?.().catch(() => { fullByBuild = quietFull = false; });
  }
  show = kind;
  opener = from;
  lastIndex = -1;
  const ok = await (kind === "build" ? viewer.startAssembly({ onChange: onBuildStep }) : viewer.startJourney({ onChange: onBuildStep }));
  if (!ok) {
    show = null;
    if (fullByBuild && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    fullByBuild = false;
    const order = kind === "build" ? `סדר ההרכבה: ${ORDER}` : `הדרך אליכם: ${JOURNEY_TEXT}`;
    caption(order, 6000);
    return announce(`האנימציה כבויה כי ביקשתם פחות תנועה. ${order}.`);
  }
  if (kind === "build") {
    $("#build-btn").textContent = "יציאה מהנגריה";
    $("#build-btn").setAttribute("aria-expanded", "true");
  }
  $("#build-pause").focus();
}
const JOURNEY_TEXT = "פירוק ללוחות, אריזה, העמסה, נסיעה ומסירה עד הדלת";

$("#build-btn").addEventListener("click", (e) => {
  if (viewer?.assembling && show === "build") return viewer.finishAssembly();
  startShow("build", e.currentTarget);
});
$("#build-pause").addEventListener("click", () => {
  if ($("#build-pause").textContent === "המשך") viewer.resume(); else viewer.pause();
});
$("#build-replay").addEventListener("click", () => { lastIndex = -1; viewer.replay(); });
$("#build-exit").addEventListener("click", () => viewer.finishAssembly());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && viewer?.assembling && !document.querySelector("[role=dialog]")) viewer.finishAssembly();
});

// "Summary and purchase": straight to the summary step, focus on its heading.
$("#buy-btn").addEventListener("click", () => {
  if (viewer?.assembling) viewer.finishAssembly();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  goStep(4);
  requestAnimationFrame(() => $("#panel h1")?.focus());
});

/**
 * A demo of buying: shows the server's price and says plainly that nothing is charged or saved. No payment
 * details are asked for, and no order or payment is created: real payment comes only after the carpenter
 * approves (PRD §9). Confirming plays "how it gets to you".
 */
async function demoBuy(from) {
  const q = S.view?.quote;
  if (!q?.available) return toast("אין כרגע מחיר לעיצוב הזה");
  const ok = await modal(`<h2>רכישה לדוגמה</h2>
    <p><span class="badge example">הדגמה בלבד</span></p>
    <p>כך תיראה הרכישה. <strong>לא מתבצע חיוב, לא נשמרת הזמנה ולא נאספים פרטי תשלום.</strong>
      רכישה אמיתית מתאפשרת רק אחרי שהנגר בודק ומאשר את העיצוב.</p>
    <div class="total"><span>סה״כ לתשלום (לדוגמה)</span><strong class="price">${money(q.total, q.currency)}</strong></div>
    <div class="buy-row"><button class="btn primary" type="button" data-ok>אישור רכישה לדוגמה</button>
      <button class="btn" type="button" data-cancel>ביטול</button></div>`, (box, close) => {
    box.querySelector("[data-ok]").onclick = () => close(true);
    box.querySelector("[data-cancel]").onclick = () => close(false);
  });
  if (!ok) return;
  announce("הרכישה לדוגמה הושלמה, בלי חיוב. עכשיו נראה איך הארון מגיע אליכם.");
  startShow("journey", from);
}

// Full screen: the 3D view with its toolbar fills the screen.
$("#full-btn").addEventListener("click", () => {
  fullByBuild = false;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else $(".stage").requestFullscreen?.().catch(() => announce("הדפדפן לא מאפשר מסך מלא"));
});
document.addEventListener("fullscreenchange", () => {
  const on = Boolean(document.fullscreenElement);
  $("#full-btn").setAttribute("aria-pressed", String(on));
  $("#full-btn").textContent = on ? "יציאה ממסך מלא" : "מסך מלא";
  if (!quietFull) announce(on ? "התצוגה במסך מלא" : "יצאתם ממסך מלא");
  quietFull = false;
  if (!on) fullByBuild = false;
});

// Exploded view: the parts spread apart so the inside shows.
function setExplode(on) {
  S = { ...S, explode: on };
  viewer.setExplode(on);
  $("#explode-btn").setAttribute("aria-pressed", String(on));
  $("#explode-btn").textContent = on ? "חיבור החלקים" : "פירוק לחלקים";
  announce(on ? "הארון מוצג מפורק לחלקים" : "הארון מוצג מחובר");
}
$("#explode-btn").addEventListener("click", () => { if (viewer && !viewer.assembling) setExplode(!S.explode); });

// Keyboard alternative to dragging the 3D view (WCAG 2.5.7). Only when the stage itself has focus.
const KEYS = { ArrowLeft: { yaw: -0.15 }, ArrowRight: { yaw: 0.15 }, ArrowUp: { pitch: -0.1 }, ArrowDown: { pitch: 0.1 },
               "+": { zoom: 0.85 }, "=": { zoom: 0.85 }, "-": { zoom: 1.18 }, _: { zoom: 1.18 } };
$(".stage").addEventListener("keydown", (e) => {
  if (e.target !== e.currentTarget || !viewer) return;
  if (e.key === "0") { e.preventDefault(); return viewer.fit(); }
  if (KEYS[e.key]) { e.preventDefault(); viewer.nudge(KEYS[e.key]); }
});
mountA11y();

start().catch((err) => {
  $("#panel").innerHTML = `<div class="alert" role="alert">${esc(err.message)}</div><p><a href="index.html">חזרה לדף הבית</a></p>`;
});
