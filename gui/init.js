// AB Lab — GUI-часть для OpenCode Desktop (contract 1.22).
// Панель показывает статус эксперимента A/B, позволяет выбрать проверяемые плагины для плеча B,
// управлять паузой/остановкой и смотреть результат. Вся работа с файлами и статистикой — на сервере (RPC id "u-ab-lab").

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

const RPC_ID = "u-ab-lab";
const PANEL_ID = "lab";
const CHIP_SLOT = "chip";
const POLL_SECONDS = 5;

module.exports = plugin.defineWindow((ctx) => {
  const I18n = ctx.GetService("I18n");
  const Server = ctx.GetService("Server");
  const Composer = ctx.GetService("Composer");
  const Sessions = ctx.GetService("Sessions");
  const Layout = ctx.GetService("Layout");
  const System = ctx.GetService("System");
  const Theme = ctx.GetService("Theme");
  const App = ctx.GetService("App");

  const changed = ctx.CreateSignal();

  const pluginEditor = ctx.CreateEditor("");
  const tokensEditor = ctx.CreateEditor("150000");
  const tasksEditor = ctx.CreateEditor("5");
  const minutesEditor = ctx.CreateEditor("0");
  const profileEditor = ctx.CreateEditor("");
  const priceEditor = ctx.CreateEditor("0, 0, 0, 0");

  const state = {
    data: null,
    report: null,
    error: "",
    loading: false,
    loadedOnce: false,
    busy: "",
    tab: "overview",
    actionError: "",
    actionCard: "",
    noticeKey: "",
    formDirty: false,
    formError: "",
    formArm: "A",
    openReport: false,
    openDiag: false,
    confirmStop: false,
    copied: false,
  };

  let disposed = false;
  let syncingForm = false;
  let requestSeq = 0;
  let pollHandle = null;
  let windowShown = true;
  let serverUp = true;
  let formRev = 0;
  let routeEpoch = 0;
  let actionSeq = 0;

  function onEditorChanged() {
    if (syncingForm || disposed) return;
    formRev++;
    if (!state.formDirty) state.formDirty = true;
    triggerChange();
  }
  for (const ed of [pluginEditor, tokensEditor, tasksEditor, minutesEditor, profileEditor, priceEditor]) {
    try {
      ed.Changed.Connect(() => onEditorChanged());
    } catch {
      /* optional */
    }
  }

  // ---------- small helpers ----------

  function triggerChange() {
    if (!disposed) changed.Fire();
  }

  function fmtInt(n) {
    return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0");
  }

  function fmtSec(ms) {
    const v = Number(ms) || 0;
    return v >= 1000 ? (v / 1000).toFixed(1).replace(".", ",") : v.toFixed(0);
  }

  function timeStr(ms) {
    const v = Number(ms) || 0;
    if (!v) return "—";
    try {
      const d = new Date(v);
      const p = (x) => String(x).padStart(2, "0");
      return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
    } catch {
      return "—";
    }
  }

  function short(text, max) {
    const s = String(text == null ? "" : text);
    return s.length > max ? s.slice(0, max - 1) + "…" : s;
  }

  function dot(color, size) {
    const s = size || 8;
    return ui.box({ w: s, h: s, radius: s / 2, fill: color });
  }

  function emptyList(list) {
    return Array.isArray(list) && list.length ? list.join(", ") : "—";
  }

  function deltaColor(text) {
    const s = String(text || "");
    if (s.startsWith("-")) return "status-success";
    if (s.startsWith("+")) return "status-danger";
    return "text-faint";
  }

  function currentSessionId() {
    try {
      const r = Sessions && typeof Sessions.Routed === "function" ? Sessions.Routed() : null;
      if (r && r.id) return r.id;
    } catch {
      /* ignore */
    }
    return "";
  }

  function directoryFor(sessionId) {
    try {
      const sid = sessionId || currentSessionId();
      if (sid && Sessions && typeof Sessions.Get === "function") {
        const s = Sessions.Get(sid);
        if (s && s.directory) return s.directory;
      }
    } catch {
      /* ignore */
    }
    try {
      const r = Sessions && typeof Sessions.Routed === "function" ? Sessions.Routed() : null;
      if (r && r.directory) return r.directory;
    } catch {
      /* ignore */
    }
    try {
      if (Composer && typeof Composer.Directory === "function") {
        const d = Composer.Directory();
        if (d) return d;
      }
    } catch {
      /* ignore */
    }
    return state.data && state.data.projectDir ? state.data.projectDir : "";
  }

  // ---------- data loading (RPC) ----------

  async function rpc(method, input, sessionId) {
    const directory = directoryFor(sessionId);
    const opts = directory ? { directory } : undefined;
    let res;
    try {
      res = await Server.RpcAsync(RPC_ID, method, input || {}, opts);
    } catch (e) {
      throw new Error(String((e && e.message) || e));
    }
    if (!res || !res.ok) {
      let msg = res && res.error ? String(res.error) : "";
      if (res && res.json && typeof res.json === "object") {
        const j = res.json;
        const d = j.data && typeof j.data === "object" ? j.data : null;
        if (j.message) msg = String(j.message);
        else if (j.error) msg = typeof j.error === "string" ? j.error : String(j.error.message || "");
        else if (d && d.message) msg = String(d.message);
      }
      if (!msg && res && res.text) msg = short(String(res.text), 200);
      if (!msg) msg = "HTTP " + (res && res.status ? res.status : 0);
      throw new Error(msg);
    }
    // POST /api/rpc/<rpcId>/<method> отвечает объектом { output: <результат метода> }.
    const json = res.json;
    if (json && typeof json === "object" && Object.prototype.hasOwnProperty.call(json, "output")) {
      return json.output && typeof json.output === "object" ? json.output : {};
    }
    return json && typeof json === "object" ? json : {};
  }

  function applyStatus(status) {
    if (!status || typeof status !== "object") return;
    state.data = status;
    if (status.config && !state.formDirty) {
      syncingForm = true;
      try {
        const pluginsText = (status.config.testedPlugins || []).join("\n");
        if (pluginEditor.Text() !== pluginsText) pluginEditor.SetText(pluginsText);
        const tokensText = String(status.config.blockTokens);
        if (tokensEditor.Text() !== tokensText) tokensEditor.SetText(tokensText);
        const tasksText = String(status.config.blockTasks);
        if (tasksEditor.Text() !== tasksText) tasksEditor.SetText(tasksText);
        const minutesText = String(status.config.switchEveryMinutes ?? 0);
        if (minutesEditor.Text() !== minutesText) minutesEditor.SetText(minutesText);
        const profileText = String(status.config.profile || "");
        if (profileEditor.Text() !== profileText) profileEditor.SetText(profileText);
        const pr = status.config.pricing || {};
        const priceText = [Number(pr.input) || 0, Number(pr.output) || 0, Number(pr.cacheRead) || 0, Number(pr.cacheWrite) || 0].join(", ");
        if (priceEditor.Text() !== priceText) priceEditor.SetText(priceText);
        state.formArm = status.config.startArm === "B" ? "B" : "A";
        state.formError = "";
      } finally {
        syncingForm = false;
      }
      formRev++;
    }
  }

  function refresh(sessionId, manual) {
    if (disposed) return;
    if (state.loading && !manual) return;
    const seq = ++requestSeq;
    state.loading = true;
    if (!state.loadedOnce) triggerChange();
    const sid = sessionId || currentSessionId();
    task.spawn(async () => {
      try {
        const status = await rpc("status", {}, sid);
        let report = null;
        if (manual || !state.report) report = await rpc("report", {}, sid).catch(() => null);
        if (disposed || seq !== requestSeq) return;
        applyStatus(status);
        if (report && report.markdown) state.report = report;
        state.error = "";
        state.loadedOnce = true;
      } catch (e) {
        if (disposed || seq !== requestSeq) return;
        state.error = String((e && e.message) || e);
      } finally {
        if (!disposed && seq === requestSeq) {
          state.loading = false;
          triggerChange();
        }
      }
    });
  }

  const ACTION_CARD = {
    save: "settings",
    pause: "quick",
    stop: "quick",
    start: "quick",
    armA: "top",
    armB: "top",
    diagA: "diag",
    diagB: "diag",
    rate: "rating",
  };

  function runAction(name, sessionId, fn, noticeKey) {
    if (state.busy || disposed) return;
    const actionId = ++actionSeq;
    const epoch = routeEpoch;
    state.busy = name;
    state.actionError = "";
    state.actionCard = ACTION_CARD[name] || "";
    state.formError = "";
    state.noticeKey = "";
    state.confirmStop = false;
    triggerChange();
    task.spawn(async () => {
      try {
        const res = await fn();
        // Пока действие выполнялось, пользователь мог переключить проект:
        // ответ старого проекта не должен затирать данные и статус нового.
        if (disposed || actionId !== actionSeq || epoch !== routeEpoch) return;
        if (res && res.ok && res.config) {
          state.formDirty = false;
          applyStatus(res);
        }
        state.busy = "";
        state.noticeKey = noticeKey || "";
        triggerChange();
        refresh(sessionId, true);
      } catch (e) {
        if (disposed || actionId !== actionSeq || epoch !== routeEpoch) return;
        state.busy = "";
        state.actionError = String((e && e.message) || e);
        triggerChange();
      }
    });
  }

  function resetForm() {
    if (state.busy) return;
    state.formDirty = false;
    state.formError = "";
    if (state.data) applyStatus(state.data);
    triggerChange();
  }

  function doSave(sessionId) {
    if (state.busy) return;
    const testedPlugins = pluginEditor
      .Text()
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const tokensRaw = tokensEditor.Text().trim().replace(/[\s\u00A0]+/g, "");
    const tasksRaw = tasksEditor.Text().trim().replace(/[\s\u00A0]+/g, "");
    const blockTokens = Number(tokensRaw);
    const blockTasks = tasksRaw === "" ? 5 : Number(tasksRaw);
    const minutesRaw = minutesEditor.Text().trim().replace(/[\s\u00A0]+/g, "");
    const switchEveryMinutes = minutesRaw === "" ? 0 : Number(minutesRaw);
    const profile = profileEditor.Text().trim().slice(0, 64);
    const priceRaw = priceEditor.Text().trim();
    let priceParts = []
    if (priceRaw) {
      const bySemi = priceRaw.split(/[;\n]+/).map((s) => s.trim()).filter(Boolean);
      const byComma = priceRaw.split(",").map((s) => s.trim());
      if (bySemi.length === 4) priceParts = bySemi;
      else if (byComma.length === 4) priceParts = byComma;
      else priceParts = priceRaw.match(/\d+(?:[.,]\d+)?/g) || [];
    }
    const priceNums = (priceParts.length ? priceParts : ["0", "0", "0", "0"]).map((s) => Number(String(s).replace(",", ".")));
    if (!Number.isFinite(blockTokens) || blockTokens < 1000) {
      state.formError = I18n.T("form.errorTokens");
      triggerChange();
      return;
    }
    if (!Number.isFinite(blockTasks) || blockTasks < 0) {
      state.formError = I18n.T("form.errorTasks");
      triggerChange();
      return;
    }
    if (!Number.isInteger(switchEveryMinutes) || switchEveryMinutes < 0 || switchEveryMinutes > 10080) {
      state.formError = I18n.T("form.errorMinutes");
      triggerChange();
      return;
    }
    if (priceNums.length !== 4 || priceNums.some((n) => !Number.isFinite(n) || n < 0)) {
      state.formError = I18n.T("form.errorPricing");
      triggerChange();
      return;
    }
    state.formError = "";
    runAction(
      "save",
      sessionId,
      () =>
        rpc(
          "saveConfig",
          {
            testedPlugins,
            blockTokens: Math.floor(blockTokens),
            blockTasks: Math.floor(blockTasks),
            switchEveryMinutes: Math.floor(switchEveryMinutes),
            startArm: state.formArm === "B" ? "B" : "A",
            profile,
            pricing: { input: priceNums[0], output: priceNums[1], cacheRead: priceNums[2], cacheWrite: priceNums[3] },
          },
          sessionId,
        ),
      "notice.saved",
    );
  }

  function togglePause(sessionId) {
    const d = state.data;
    if (!d || !d.enabled || state.busy) return;
    const next = !d.paused;
    runAction("pause", sessionId, () => rpc("pause", { paused: next }, sessionId), next ? "notice.paused" : "notice.resumed");
  }

  function stopExperiment(sessionId) {
    runAction("stop", sessionId, () => rpc("stopExperiment", {}, sessionId), "notice.stopped");
  }

  function startExperiment(sessionId) {
    runAction("start", sessionId, () => rpc("saveConfig", { enabled: true }, sessionId), "notice.started");
  }

  function switchToArm(sessionId, arm, diag) {
    const a = arm === "B" ? "B" : "A";
    const action = (diag ? "diag" : "arm") + a;
    runAction(action, sessionId, () => rpc("switchArm", { arm: a }, sessionId), a === "B" ? "notice.armB" : "notice.armA");
  }

  function rateLast(sessionId, rating) {
    runAction("rate", sessionId, () => rpc("rate", { rating }, sessionId), "notice.rated");
  }

  function copyReport(sessionId) {
    const md = state.report && state.report.markdown ? state.report.markdown : "";
    if (!md) {
      refresh(sessionId, true);
      return;
    }
    try {
      System.CopyText(md);
      state.copied = true;
      triggerChange();
      task.delay(1.5, () => {
        if (disposed) return;
        state.copied = false;
        triggerChange();
      });
    } catch {
      /* ignore */
    }
  }

  function openPanel(sessionId) {
    const sid = sessionId || currentSessionId();
    try {
      if (Layout && typeof Layout.OpenPanel === "function") Layout.OpenPanel(PANEL_ID, sid ? { sessionId: sid } : undefined);
    } catch {
      /* ignore */
    }
    if (state.tab !== "overview") {
      state.tab = "overview";
      triggerChange();
    }
    refresh(sid, true);
  }

  function toggleDiag() {
    state.openDiag = !state.openDiag;
    triggerChange();
  }

  function toggleReport() {
    state.openReport = !state.openReport;
    triggerChange();
  }

  // ---------- chip (session.header slot) ----------

  function chipInfo() {
    const d = state.data;
    if (!d || !d.block || !d.config) {
      if (state.error) return { dot: "text-faint", text: "AB Lab", sub: "—", tip: state.error };
      return { dot: "text-faint", text: "AB Lab", sub: "…", tip: I18n.T("chip.loading") };
    }
    if (!d.enabled) return { dot: "text-faint", text: "AB Lab", sub: I18n.T("chip.stopped"), tip: I18n.T("chip.stoppedTip") };
    if (d.paused) return { dot: "status-warning", text: "AB Lab", sub: d.arm + " · " + I18n.T("chip.paused"), tip: I18n.T("chip.pausedTip") };
    const observe = d.experiment && d.experiment.observeOnly;
    if (observe) return { dot: "status-success", text: "AB Lab", sub: "A · " + I18n.T("chip.observe"), tip: I18n.T("chip.observeTip") };
    const pct = Math.max(d.block.tokensPct || 0, d.block.tasksPct || 0);
    const mismatch = d.actual && d.actual.known && !d.actual.matched;
    const parallelWarn = !!(d.parallel && d.parallel.warning);
    let tip = I18n.T("chip.tip", {
      arm: d.arm,
      pct,
      tokens: fmtInt(d.block.tokens),
      max: fmtInt(d.block.blockTokens),
      tasks: fmtInt(d.block.tasks),
      taskMax: d.block.blockTasks > 0 ? fmtInt(d.block.blockTasks) : "∞",
    });
    if (mismatch) tip += "\n" + I18n.T("chip.mismatchTip");
    if (parallelWarn) tip += "\n" + I18n.T("chip.parallelTip");
    return {
      dot: mismatch ? "status-danger" : parallelWarn ? "status-warning" : "status-success",
      text: "AB Lab",
      sub: d.arm + " · " + pct + "%" + (mismatch ? " !" : "") + (parallelWarn ? " ∥" : ""),
      tip,
    };
  }

  function chipVersion() {
    const d = state.data;
    const t = Theme && typeof Theme.Current === "function" ? Theme.Current() : { id: "-", scheme: "-" };
    return [
      changed.Version(),
      I18n.Locale().id,
      t.id,
      t.scheme,
      d ? d.version : "-",
      d ? d.now : 0,
      d ? d.arm : "-",
      d ? (d.enabled ? "1" : "0") + (d.paused ? "1" : "0") : "-",
      d ? (d.experiment && d.experiment.id) || "-" : "-",
      d ? (d.experiment && d.experiment.observeOnly ? "o" : "c") : "-",
      d && d.parallel && d.parallel.warning ? "p" : "-",
      d && d.block ? d.block.tokens + ":" + d.block.tasks + ":" + d.switches : "-",
      d && d.actual ? (d.actual.matched ? "m" : "x") + (d.actual.known ? "k" : "u") : "-",
      state.error ? "e" : "n",
    ].join("|");
  }

  function renderChip(view, props) {
    const sessionId = props && props.sessionId;
    const compact = !!(props && props.compact);
    return view.Memo("ab-lab:chip-root", chipVersion() + ":" + (compact ? "c" : "f"), () => {
      const info = chipInfo();
      const kids = [dot(info.dot, 8)];
      if (!compact) {
        kids.push(ui.text(info.text, { size: 12, weight: "semibold", color: "text-chrome", noWrap: true }));
        if (info.sub) kids.push(ui.text(info.sub, { size: 12, weight: "medium", color: "text-muted", noWrap: true }));
      } else {
        kids.push(ui.text(state.data && state.data.arm ? state.data.arm : "AB", { size: 12, weight: "semibold", color: "text-chrome", noWrap: true }));
      }
      const chip = ui.row(
        {
          key: "ab-lab:chip",
          h: 24,
          px: 6,
          gap: 6,
          align: "center",
          radius: 4,
          hover: "surface-hover",
          hoverTransition: "instant",
          cursor: "pointer",
          role: "button",
          focusable: true,
          label: "AB Lab",
          help: info.tip,
          helpSide: "bottom",
          onPress: view.Handler(() => openPanel(sessionId)),
        },
        kids,
      );
      return ui.row({ gap: 6, align: "center" }, [chip]);
    });
  }

  // ---------- panel ----------

  function card(title, children) {
    return ui.col({ w: "full", gap: 8, pad: 10, radius: 8, fill: "surface-1" }, [
      ui.text(title, { size: 12, weight: "semibold", color: "text-strong", noWrap: true }),
      ...children.filter(Boolean),
    ]);
  }

  function labelText(text, extra) {
    return ui.text(text, Object.assign({ size: 11, color: "text-faint", wrap: true }, extra || {}));
  }

  /** Feedback for the card/block that triggered the action (keeps notices/errors next to the buttons). */
  function feedback(cardName) {
    const out = [];
    if (state.actionError && state.actionCard === cardName) {
      out.push(ui.text(I18n.T("error.action", { message: state.actionError }), { size: 11, color: "status-danger", wrap: true }));
    }
    if (state.noticeKey && state.actionCard === cardName) {
      out.push(ui.text(I18n.T(state.noticeKey), { size: 11, color: "status-success", wrap: true }));
    }
    return out;
  }

  /**
   * Two direct arm buttons: A (standard) and B (with tested plugins).
   * Top bar (`diag=false`): compact A / B buttons right of the panel tabs, with full names in the tooltip.
   * Diagnostics (`diag=true`): full labels A · standard / B · with plugins.
   * The current arm is highlighted and disabled; the other one switches the arm for the next root session.
   */
  function armButtons(d, view, sessionId, diag) {
    const busy = !!state.busy;
    const observe = !!(d.experiment && d.experiment.observeOnly);
    const locked = busy || !d.enabled || d.paused || observe;
    const isA = d.arm === "A";
    const isB = d.arm === "B";
    const actionA = (diag ? "diag" : "arm") + "A";
    const actionB = (diag ? "diag" : "arm") + "B";
    return [
      ui.button({
        key: diag ? "ab-lab:diag-a" : "ab-lab:arm-a",
        text: busy === actionA ? I18n.T("status.loading") : diag ? I18n.T("action.armA") : "A",
        label: I18n.T("action.armA"),
        variant: isA ? "primary" : "outline",
        size: "small",
        disabled: locked || isA,
        onPress: view.Handler(() => switchToArm(sessionId, "A", diag)),
      }),
      ui.button({
        key: diag ? "ab-lab:diag-b" : "ab-lab:arm-b",
        text: busy === actionB ? I18n.T("status.loading") : diag ? I18n.T("action.armB") : "B",
        label: I18n.T("action.armB"),
        variant: isB ? "primary" : "outline",
        size: "small",
        disabled: locked || isB,
        onPress: view.Handler(() => switchToArm(sessionId, "B", diag)),
      }),
    ];
  }

  function setTab(tab) {
    state.tab = tab === "result" ? "result" : tab === "settings" ? "settings" : "overview";
    triggerChange();
  }

  function armValue(arm, key, fmt) {
    return arm && Number(arm.tasks) > 0 ? fmt(arm[key]) : "—";
  }

  function statCol(label, value, valueColor) {
    return ui.col({ gap: 2, grow: 1, shrink: true, minW: 0 }, [
      ui.text(label, { size: 10, color: "text-faint", noWrap: true, truncate: true }),
      ui.text(value, { size: 13, weight: "semibold", color: valueColor || "text-strong", noWrap: true, tabular: true, truncate: true }),
    ]);
  }

  function metricRow(label, a, b, delta, dcolor) {
    return ui.row({ w: "full", gap: 6, align: "center" }, [
      ui.text(label, { size: 12, color: "text-weak", grow: 1, shrink: true, noWrap: true, truncate: true }),
      ui.text(a, { size: 12, color: "text-strong", w: 64, textAlign: "end", tabular: true, noWrap: true }),
      ui.text(b, { size: 12, color: "text-strong", w: 64, textAlign: "end", tabular: true, noWrap: true }),
      ui.text(delta, { size: 12, color: dcolor || "text-faint", w: 62, textAlign: "end", tabular: true, noWrap: true }),
    ]);
  }

  function quickButtons(d, view, sessionId) {
    const busy = !!state.busy;
    const out = [];
    const buttons = [];
    if (!d.enabled) {
      buttons.push(
        ui.button({
          key: "ab-lab:start",
          text: busy === "start" ? I18n.T("status.loading") : I18n.T("action.start"),
          variant: "primary",
          size: "small",
          disabled: busy,
          onPress: view.Handler(() => startExperiment(sessionId)),
        }),
      );
    } else {
      buttons.push(
        ui.button({
          key: "ab-lab:pause",
          text: d.paused ? I18n.T("action.resume") : I18n.T("action.pause"),
          variant: d.paused ? "primary" : "outline",
          size: "small",
          disabled: busy,
          onPress: view.Handler(() => togglePause(sessionId)),
        }),
      );
    }
    buttons.push(
      ui.button({
        key: "ab-lab:rebuild",
        text: busy === "report" ? I18n.T("status.loading") : I18n.T("action.rebuild"),
        icon: "refresh",
        variant: "outline",
        size: "small",
        disabled: busy,
        onPress: view.Handler(() => refresh(sessionId, true)),
      }),
    );
    if (d.enabled && !state.confirmStop) {
      buttons.push(
        ui.button({
          key: "ab-lab:stop",
          text: I18n.T("action.stop"),
          icon: "outline-trash",
          variant: "ghost",
          size: "small",
          disabled: busy,
          onPress: view.Handler(() => {
            state.confirmStop = true;
            triggerChange();
          }),
        }),
      );
    }
    out.push(ui.row({ w: "full", gap: 6, align: "center", wrap: true }, buttons));
    if (d.enabled && state.confirmStop) {
      out.push(
        ui.col({ w: "full", gap: 6, pad: 8, radius: 6, fill: "status-warning-bg" }, [
          ui.text(I18n.T("diag.stopNote"), { size: 11, color: "status-warning", wrap: true }),
          ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
            ui.button({
              key: "ab-lab:stop-confirm",
              text: busy === "stop" ? I18n.T("status.loading") : I18n.T("action.confirmStop"),
              variant: "danger",
              size: "small",
              disabled: busy,
              onPress: view.Handler(() => stopExperiment(sessionId)),
            }),
            ui.button({
              key: "ab-lab:stop-cancel",
              text: I18n.T("action.cancel"),
              variant: "outline",
              size: "small",
              disabled: busy,
              onPress: view.Handler(() => {
                state.confirmStop = false;
                triggerChange();
              }),
            }),
          ]),
        ]),
      );
    }
    return out;
  }

  function renderOverview(d, view, sessionId) {
    const s = d.summary || {};
    const A = (s.arms && s.arms.A) || {};
    const B = (s.arms && s.arms.B) || {};
    const delta = s.delta || {};
    const readiness = s.readiness || d.readiness || {};
    const observe = !!(d.experiment && d.experiment.observeOnly);
    const busy = !!state.busy;
    const collectingText = !d.enabled ? I18n.T("status.stopped") : d.paused ? I18n.T("status.paused") : observe ? I18n.T("status.observe") : I18n.T("status.active");
    const collectingVariant = !d.enabled ? "neutral" : d.paused ? "warning" : observe ? "subtle" : "success";

    const kids = [];

    // --- Now: arm, state, plugins, progress, quick actions ---
    const armDesc = d.arm === "A" ? I18n.T("now.armADesc") : I18n.T("now.armBDesc");
    kids.push(
      ui.row({ w: "full", gap: 8, align: "center" }, [
        ui.badge({ text: d.arm, variant: d.arm === "B" ? "accent" : "neutral", standard: true }),
        ui.col({ gap: 1, grow: 1, shrink: true, minW: 0 }, [
          ui.text(I18n.T("now.arm") + ": " + d.arm, { size: 12, weight: "semibold", color: "text-strong", noWrap: true, truncate: true }),
          ui.text(armDesc, { size: 11, color: "text-weak", wrap: true }),
        ]),
        ui.badge({ text: collectingText, variant: collectingVariant }),
      ]),
    );

    const actual = d.actual || {};
    const actualOk = !!actual.known && !!actual.matched;
    const actualLabel = !actual.known ? I18n.T("now.actualUnknown") : actualOk ? I18n.T("now.actualOk") : I18n.T("now.actualMismatch");
    const actualVariant = !actual.known ? "neutral" : actualOk ? "success" : "danger";
    const expId = d.experiment && d.experiment.id ? d.experiment.id : I18n.T("now.experimentNone");
    const tested = (d.config && d.config.testedPlugins) || [];
    const testedText = tested.length ? tested.join(", ") : I18n.T("overview.actualNone");
    kids.push(
      ui.row({ w: "full", gap: 6, align: "center" }, [
        ui.text(I18n.T("overview.experiment", { id: expId }) + " · " + I18n.T("overview.plugins", { list: testedText }), {
          size: 11,
          color: "text-weak",
          grow: 1,
          shrink: true,
          noWrap: true,
          truncate: true,
        }),
        ui.badge({ text: actualLabel, variant: actualVariant }),
      ]),
    );
    if (actual.known && !actual.matched) {
      if (actual.missing && actual.missing.length) kids.push(ui.text(I18n.T("now.missing", { list: actual.missing.join(", ") }), { size: 11, color: "status-danger", wrap: true }));
      if (actual.unexpected && actual.unexpected.length) kids.push(ui.text(I18n.T("now.unexpected", { list: actual.unexpected.join(", ") }), { size: 11, color: "status-danger", wrap: true }));
    }
    if (d.parallel && d.parallel.warning) {
      kids.push(
        ui.col({ w: "full", gap: 4, pad: 8, radius: 6, fill: "status-warning-bg" }, [
          ui.text(I18n.T("overview.parallelWarning"), { size: 11, color: "status-warning", wrap: true }),
        ]),
      );
    }
    if (d.config && d.config.profile) {
      kids.push(ui.text(I18n.T("overview.profile", { name: d.config.profile }), { size: 11, color: "text-weak", wrap: true }));
    }
    if (d.config && d.config.switchEveryMinutes > 0) {
      kids.push(
        ui.text(
          I18n.T("overview.schedule", {
            minutes: d.config.switchEveryMinutes,
            next: d.schedule && d.schedule.nextSwitchAt ? timeStr(d.schedule.nextSwitchAt) : "—",
          }),
          { size: 11, color: "text-weak", wrap: true },
        ),
      );
    }

    if (observe) {
      kids.push(
        ui.col({ w: "full", gap: 6, pad: 8, radius: 6, fill: "status-info-bg" }, [
          ui.text(I18n.T("overview.observe"), { size: 11, color: "text-weak", wrap: true }),
          ui.button({
            key: "ab-lab:goto-settings",
            text: I18n.T("overview.setup"),
            variant: "outline",
            size: "small",
            disabled: busy,
            onPress: view.Handler(() => setTab("settings")),
          }),
        ]),
      );
    } else {
      const blk = d.block || {};
      kids.push(
        ui.progressBar({
          value: Math.min(Number(blk.tokens) || 0, blk.blockTokens || 1),
          max: blk.blockTokens || 1,
          tone: blk.tokensPct >= 100 || blk.tasksPct >= 100 ? "warning" : "accent",
          height: 6,
          w: "full",
        }),
      );
      kids.push(
        ui.row({ w: "full", gap: 6, align: "center" }, [
          ui.text(I18n.T("block.tokens", { tokens: fmtInt(blk.tokens), max: fmtInt(blk.blockTokens) }), { size: 11, color: "text-weak", grow: 1, shrink: true, noWrap: true, truncate: true }),
          ui.text(
            blk.blockTasks > 0
              ? I18n.T("block.tasks", { tasks: fmtInt(blk.tasks), max: fmtInt(blk.blockTasks) })
              : I18n.T("block.tasksOff", { tasks: fmtInt(blk.tasks) }),
            { size: 11, color: "text-weak", noWrap: true },
          ),
        ]),
      );
      kids.push(
        ui.text(I18n.T("overview.blockMeta", { n: (blk.index || 0) + 1, switches: d.switches || 0, time: d.lastEventAt ? timeStr(d.lastEventAt) : "—" }), {
          size: 10,
          color: "text-faint",
          wrap: true,
        }),
      );
    }
    if (d.paused) {
      kids.push(ui.col({ w: "full", gap: 4, pad: 8, radius: 6, fill: "status-warning-bg" }, [ui.text(I18n.T("block.pausedNote"), { size: 11, color: "status-warning", wrap: true })]));
    }
    if (d.toggle && (d.toggle.status === "foreign" || d.toggle.status === "disabled" || d.toggle.status === "error")) {
      const msg =
        d.toggle.status === "foreign"
          ? I18n.T("toggle.foreign")
          : d.toggle.status === "disabled"
            ? I18n.T("toggle.disabled")
            : I18n.T("toggle.error", { message: String(d.toggle.message || "") });
      kids.push(ui.col({ w: "full", gap: 4, pad: 8, radius: 6, fill: "status-warning-bg" }, [ui.text(msg, { size: 11, color: "status-warning", wrap: true })]));
    }

    kids.push(...quickButtons(d, view, sessionId));
    kids.push(...feedback("quick"));

    const nowCard = card(I18n.T("section.now"), kids);

    // --- Quick result ---
    const rKids = [];
    const rVariant = readiness.level === "extended" ? "success" : readiness.level === "preliminary" ? "accent" : readiness.level === "first" ? "warning" : "neutral";
    rKids.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.text(I18n.T("res.readiness") + ":", { size: 11, color: "text-faint", noWrap: true }),
        ui.badge({ text: readiness.label || "—", variant: rVariant }),
      ]),
    );
    if (readiness.level === "insufficient") {
      rKids.push(ui.text(I18n.T("overview.need", { n: readiness.nextLevelAt || 3 }), { size: 11, color: "text-weak", wrap: true }));
    }
    rKids.push(
      ui.row({ w: "full", gap: 10, align: "start" }, [
        statCol(I18n.T("overview.tasks"), `${Number(A.tasks) || 0} / ${Number(B.tasks) || 0}`),
        statCol(I18n.T("overview.tokens"), armValue(A, "avgTokensPerTask", fmtInt) + " → " + armValue(B, "avgTokensPerTask", fmtInt)),
        statCol(I18n.T("overview.delta"), delta.avgTokensPerTask || "—", deltaColor(delta.avgTokensPerTask)),
      ]),
    );
    if (!observe && (!(Number(B.tasks) > 0) || !(Number(A.tasks) > 0))) {
      rKids.push(ui.text(I18n.T(!(Number(B.tasks) > 0) ? "overview.noB" : "overview.noA"), { size: 11, color: "text-weak", wrap: true }));
    }
    const warnings = Array.isArray(s.warnings) ? s.warnings : [];
    if (warnings.length) {
      rKids.push(
        ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
          ui.text(I18n.T("overview.warningsShort", { n: warnings.length }), { size: 11, color: "text-weak", grow: 1, shrink: true, wrap: true }),
          ui.button({
            key: "ab-lab:goto-result",
            text: I18n.T("overview.openResult"),
            variant: "ghost",
            size: "small",
            onPress: view.Handler(() => setTab("result")),
          }),
        ]),
      );
    }
    const hasTasks = (Number(s.tasksTotalInExperiment) || 0) > 0;
    if (hasTasks) {
      rKids.push(
        ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
          ui.text(I18n.T("res.rateLast"), { size: 11, color: "text-faint", grow: 1, shrink: true, wrap: true }),
          ui.button({
            key: "ab-lab:rate-good",
            text: I18n.T("action.rateGood"),
            variant: "outline",
            size: "small",
            disabled: busy || !d.enabled,
            onPress: view.Handler(() => rateLast(sessionId, "good")),
          }),
          ui.button({
            key: "ab-lab:rate-bad",
            text: I18n.T("action.rateBad"),
            variant: "outline",
            size: "small",
            disabled: busy || !d.enabled,
            onPress: view.Handler(() => rateLast(sessionId, "bad")),
          }),
        ]),
      );
    }
    rKids.push(...feedback("rating"));
    const resultCard = card(I18n.T("overview.summary"), rKids);

    return ui.col({ w: "full", gap: 10 }, [nowCard, resultCard]);
  }

  function renderResult(d, view, sessionId) {
    const s = d.summary || {};
    const A = (s.arms && s.arms.A) || {};
    const B = (s.arms && s.arms.B) || {};
    const delta = s.delta || {};
    const readiness = s.readiness || d.readiness || {};
    const observe = !!(d.experiment && d.experiment.observeOnly);
    const quality = s.quality || { note: "", A: {}, B: {} };
    const excluded = s.tasksExcluded || { mismatch: 0, unknown: 0, parallel: 0, otherExperiment: 0 };
    const kids = [];

    if (observe) {
      kids.push(ui.col({ w: "full", gap: 4, pad: 8, radius: 6, fill: "status-info-bg" }, [ui.text(I18n.T("res.observeOnly"), { size: 11, color: "text-weak", wrap: true })]));
    }

    const level = readiness.level || "insufficient";
    const rVariant = level === "extended" ? "success" : level === "preliminary" ? "accent" : level === "first" ? "warning" : "neutral";
    kids.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.text(I18n.T("res.readiness") + ":", { size: 11, color: "text-faint", noWrap: true }),
        ui.badge({ text: readiness.label || "—", variant: rVariant }),
      ]),
    );
    if (readiness.note) kids.push(labelText(readiness.note));

    // table: empty arm values are shown as "—" rather than 0
    const avgErrors = (arm) => (Number(arm.avgErrorSteps) || 0) + (Number(arm.avgToolErrors) || 0);
    const errVal = (arm) => {
      if (!(Number(arm.tasks) > 0)) return "—";
      const v = avgErrors(arm);
      return v ? v.toFixed(2).replace(".", ",") : "0";
    };
    const val = (arm, key, fmt) => armValue(arm, key, fmt);
    const pairVal = (arm, expr) => (Number(arm.tasks) > 0 ? expr(arm) : "—");
    kids.push(
      ui.col({ w: "full", gap: 4 }, [
        ui.row({ w: "full", gap: 6, align: "center" }, [
          ui.text(I18n.T("res.metric"), { size: 11, color: "text-faint", grow: 1, shrink: true, noWrap: true, truncate: true }),
          ui.text(I18n.T("res.colA"), { size: 11, color: "text-faint", w: 64, textAlign: "end", noWrap: true }),
          ui.text(I18n.T("res.colB"), { size: 11, color: "text-faint", w: 64, textAlign: "end", noWrap: true }),
          ui.text(I18n.T("res.colDelta"), { size: 11, color: "text-faint", w: 62, textAlign: "end", noWrap: true }),
        ]),
        metricRow(I18n.T("res.metricTasks"), String(A.tasks || 0), String(B.tasks || 0), "—"),
        metricRow(I18n.T("res.metricTokens"), val(A, "avgTokensPerTask", fmtInt), val(B, "avgTokensPerTask", fmtInt), delta.avgTokensPerTask || "—", deltaColor(delta.avgTokensPerTask)),
        metricRow(I18n.T("res.metricFresh"), val(A, "avgFreshPerTask", fmtInt), val(B, "avgFreshPerTask", fmtInt), delta.avgFreshPerTask || "—", deltaColor(delta.avgFreshPerTask)),
        metricRow(I18n.T("res.metricCacheRead"), val(A, "avgCacheRead", fmtInt), val(B, "avgCacheRead", fmtInt), delta.avgCacheRead || "—", deltaColor(delta.avgCacheRead)),
        metricRow(I18n.T("res.metricLatency"), val(A, "avgLatencyMs", fmtSec), val(B, "avgLatencyMs", fmtSec), delta.avgLatencyMs || "—", deltaColor(delta.avgLatencyMs)),
        metricRow(I18n.T("res.metricErrors"), errVal(A), errVal(B), "—"),
        metricRow(I18n.T("res.metricQuality"), pairVal(A, (x) => (x.good || 0) + " / " + (x.bad || 0)), pairVal(B, (x) => (x.good || 0) + " / " + (x.bad || 0)), "—"),
      ]),
    );

    const rated = (Number(A.rated) || 0) + (Number(B.rated) || 0);
    kids.push(ui.text(rated > 0 ? I18n.T("res.qualityRated") + " " + (quality.note || "") : I18n.T("res.qualityNone"), { size: 11, color: "text-weak", wrap: true }));

    const toolCls = (arm) => (arm && arm.tools && arm.tools.classes) || {};
    const tA = toolCls(A);
    const tB = toolCls(B);
    const tCount = (x, k) => (x[k] && Number(x[k].calls)) || 0;
    kids.push(
      ui.text(
        I18n.T("res.toolsLine", {
          ar: tCount(tA, "read"),
          aw: tCount(tA, "write"),
          ash: tCount(tA, "shell"),
          br: tCount(tB, "read"),
          bw: tCount(tB, "write"),
          bsh: tCount(tB, "shell"),
        }),
        { size: 11, color: "text-weak", wrap: true },
      ),
    );
    const money4 = (v) => "$" + (Number(v) || 0).toFixed(4);
    if (s.pricingConfigured) {
      kids.push(
        metricRow(
          I18n.T("res.metricEstimatedCost"),
          val(A, "avgEstimatedCost", money4),
          val(B, "avgEstimatedCost", money4),
          delta.avgEstimatedCost || "—",
          deltaColor(delta.avgEstimatedCost),
        ),
      );
      kids.push(
        metricRow(
          I18n.T("res.metricEstimatedGood"),
          A.good ? money4(A.estimatedCostPerGoodTask) : "—",
          B.good ? money4(B.estimatedCostPerGoodTask) : "—",
          "—",
        ),
      );
    }

    const profiles = Array.isArray(s.profiles) ? s.profiles : [];
    if (profiles.length) {
      kids.push(labelText(I18n.T("res.profilesTitle"), { size: 12, color: "text-strong", weight: "semibold" }));
      for (const p of profiles.slice(0, 10)) {
        const current = d.config && d.config.profile && p.label === d.config.profile;
        kids.push(
          ui.text(
            I18n.T("res.profileLine", {
              label: p.label,
              a: p.tasksA,
              b: p.tasksB,
              ta: p.tasksA ? fmtInt(p.avgTokensA) : "—",
              tb: p.tasksB ? fmtInt(p.avgTokensB) : "—",
            }),
            { size: 11, color: current ? "text-strong" : "text-weak", wrap: true },
          ),
        );
      }
    }

    const models = Array.isArray(s.models) ? s.models : [];
    if (models.length > 1) {
      kids.push(labelText(I18n.T("res.modelsTitle"), { size: 12, color: "text-strong", weight: "semibold" }));
      for (const m of models) {
        kids.push(
          ui.text(
            I18n.T("res.modelLine", {
              model: m.model,
              a: m.tasksA,
              b: m.tasksB,
              ta: m.tasksA > 0 ? fmtInt(m.avgTokensPerTaskA) : "—",
              tb: m.tasksB > 0 ? fmtInt(m.avgTokensPerTaskB) : "—",
              delta: m.deltaTokensPerTask || "—",
            }),
            { size: 11, color: "text-weak", wrap: true },
          ),
        );
      }
    }

    const excludedTotal = (Number(excluded.mismatch) || 0) + (Number(excluded.unknown) || 0) + (Number(excluded.parallel) || 0) + (Number(excluded.otherExperiment) || 0);
    if (excludedTotal > 0) {
      kids.push(
        ui.text(
          I18n.T("res.excluded", {
            mismatch: excluded.mismatch || 0,
            unknown: excluded.unknown || 0,
            parallel: excluded.parallel || 0,
            other: excluded.otherExperiment || 0,
          }),
          { size: 11, color: "text-weak", wrap: true },
        ),
      );
    }

    const warnings = Array.isArray(s.warnings) ? s.warnings : [];
    kids.push(labelText(I18n.T("res.warnings"), { size: 12, color: "text-strong", weight: "semibold" }));
    if (warnings.length) {
      for (const w of warnings) kids.push(ui.text("• " + w, { size: 11, color: "text-weak", wrap: true }));
    } else {
      kids.push(ui.text(I18n.T("res.noWarnings"), { size: 11, color: "text-weak", wrap: true }));
    }

    kids.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.button({
          key: "ab-lab:copy",
          text: state.copied ? I18n.T("action.copied") : I18n.T("action.copyReport"),
          icon: state.copied ? "check" : "copy",
          variant: "primary",
          size: "small",
          disabled: !!state.busy || !(state.report && state.report.markdown),
          onPress: view.Handler(() => copyReport(sessionId)),
        }),
        ui.button({
          key: "ab-lab:reveal",
          text: I18n.T("action.reveal"),
          icon: "folder",
          variant: "outline",
          size: "small",
          disabled: !d.dataDir,
          onPress: view.Handler(() => {
            try {
              if (d.dataDir) System.Reveal(d.dataDir);
            } catch {
              /* ignore */
            }
          }),
        }),
      ]),
    );
    if (d.reportPath) kids.push(ui.text(I18n.T("res.footer", { report: d.reportPath }), { size: 10, color: "text-faint", wrap: true, selectable: true }));

    const md = state.report && state.report.markdown ? state.report.markdown : "";
    kids.push(
      ui.collapsible(
        {
          key: "ab-lab:report-md",
          title: I18n.T("section.report"),
          open: state.openReport,
          ghost: true,
          size: "small",
          onToggle: view.Handler(() => toggleReport()),
        },
        [md ? ui.markdown({ source: md, size: 12, selectable: true }) : ui.text(I18n.T("res.noReport"), { size: 11, color: "text-weak", wrap: true })],
      ),
    );

    return card(I18n.T("section.result"), kids);
  }

  function renderSettings(d, view, sessionId) {
    const busy = !!state.busy;
    const kids = [];
    if (state.formDirty && !busy) kids.push(ui.badge({ text: I18n.T("form.dirty"), variant: "warning" }));

    kids.push(labelText(I18n.T("field.profile"), { size: 12, color: "text-strong", weight: "semibold" }));
    kids.push(ui.field({ key: "ab-lab:profile", editor: profileEditor, mono: true, placeholder: I18n.T("field.profilePlaceholder"), disabled: busy }));
    kids.push(labelText(I18n.T("field.profileHint")));

    kids.push(labelText(I18n.T("field.plugins"), { size: 12, color: "text-strong", weight: "semibold" }));
    kids.push(
      ui.field({
        key: "ab-lab:plugins",
        editor: pluginEditor,
        multiline: true,
        mono: true,
        placeholder: I18n.T("field.pluginsPlaceholder"),
        disabled: busy,
      }),
    );
    kids.push(labelText(I18n.T("field.pluginsHint")));

    kids.push(
      ui.row({ w: "full", gap: 8, align: "start" }, [
        ui.col({ gap: 3, grow: 1, shrink: true, minW: 0 }, [
          ui.text(I18n.T("field.blockTokens"), { size: 12, color: "text-strong", weight: "semibold", noWrap: true, truncate: true }),
          ui.field({ key: "ab-lab:tokens", editor: tokensEditor, mono: true, disabled: busy }),
        ]),
        ui.col({ gap: 3, grow: 1, shrink: true, minW: 0 }, [
          ui.text(I18n.T("field.blockTasks"), { size: 12, color: "text-strong", weight: "semibold", noWrap: true, truncate: true }),
          ui.field({ key: "ab-lab:tasks", editor: tasksEditor, mono: true, disabled: busy }),
        ]),
      ]),
    );
    kids.push(labelText(I18n.T("field.blockTasksHint")));

    kids.push(labelText(I18n.T("field.switchEveryMinutes"), { size: 12, color: "text-strong", weight: "semibold" }));
    kids.push(ui.field({ key: "ab-lab:minutes", editor: minutesEditor, mono: true, disabled: busy }));
    kids.push(labelText(I18n.T("field.switchEveryMinutesHint")));

    kids.push(labelText(I18n.T("field.pricing"), { size: 12, color: "text-strong", weight: "semibold" }));
    kids.push(ui.field({ key: "ab-lab:pricing", editor: priceEditor, mono: true, placeholder: I18n.T("field.pricingPlaceholder"), disabled: busy }));
    kids.push(labelText(I18n.T("field.pricingHint")));

    kids.push(
      ui.col({ gap: 4 }, [
        ui.text(I18n.T("field.startArm"), { size: 12, color: "text-strong", weight: "semibold", noWrap: true }),
        ui.tabs({
          items: [
            { id: "A", label: I18n.T("field.startArmA") },
            { id: "B", label: I18n.T("field.startArmB") },
          ],
          value: state.formArm,
          variant: "pill",
          size: "small",
          onChange: view.Handler((ev) => {
            if (busy) return;
            const next = ev && ev.value === "B" ? "B" : "A";
            state.formArm = next;
            state.formDirty = true;
            formRev++;
            triggerChange();
          }),
        }),
        labelText(I18n.T("field.startArmHint")),
      ]),
    );

    if (state.formError) kids.push(ui.text(state.formError, { size: 11, color: "status-danger", wrap: true }));
    kids.push(...feedback("settings"));

    kids.push(
      ui.row({ w: "full", gap: 6, align: "center", wrap: true }, [
        ui.button({
          key: "ab-lab:save",
          text: busy === "save" ? I18n.T("status.loading") : I18n.T("action.save"),
          variant: "primary",
          size: "small",
          disabled: busy,
          onPress: view.Handler(() => doSave(sessionId)),
        }),
        ui.button({
          key: "ab-lab:reset",
          text: I18n.T("action.reset"),
          variant: "outline",
          size: "small",
          disabled: busy || !state.formDirty,
          onPress: view.Handler(() => resetForm()),
        }),
      ]),
    );

    const diagKids = [];
    diagKids.push(labelText(I18n.T("diag.note")));
    diagKids.push(ui.row({ w: "full", gap: 6, align: "center", wrap: true }, armButtons(d, view, sessionId, true)));
    diagKids.push(...feedback("diag"));
    kids.push(
      ui.collapsible(
        {
          key: "ab-lab:diag",
          title: I18n.T("diag.title"),
          open: state.openDiag,
          ghost: true,
          size: "small",
          onToggle: view.Handler(() => toggleDiag()),
        },
        diagKids,
      ),
    );

    return card(I18n.T("section.settings"), kids);
  }

  function panelVersion() {
    const d = state.data;
    const t = Theme && typeof Theme.Current === "function" ? Theme.Current() : { id: "-", scheme: "-" };
    return [
      changed.Version(),
      formRev,
      state.tab,
      state.actionCard,
      I18n.Locale().id,
      t.id,
      t.scheme,
      d ? d.version : "-",
      d ? d.now : 0,
      d ? d.arm : "-",
      d ? (d.enabled ? "1" : "0") + (d.paused ? "1" : "0") : "-",
      d ? (d.experiment && d.experiment.id) || "-" : "-",
      d ? (d.experiment && d.experiment.observeOnly ? "o" : "c") : "-",
      d && d.block ? d.block.tokens + ":" + d.block.tasks + ":" + d.block.tokensPct + ":" + d.block.tasksPct + ":" + d.switches + ":" + (d.lastEventAt || 0) : "-",
      d && d.actual ? (d.actual.matched ? "m" : "x") + (d.actual.known ? "k" : "u") + ":" + (d.actual.missing || []).join(",") : "-",
      d && d.toggle ? d.toggle.status : "-",
      state.loading ? "1" : "0",
      state.busy,
      state.error ? "e" : "n",
      state.formDirty ? "d" : "n",
      state.formError,
      state.actionError,
      state.noticeKey,
      state.formArm,
      state.openReport ? "r" : "-",
      state.openDiag ? "g" : "-",
      state.confirmStop ? "s" : "-",
      state.copied ? "c" : "-",
      state.report && state.report.summary ? state.report.summary.generatedAt || 0 : 0,
      state.report && state.report.markdown ? state.report.markdown.length : 0,
    ].join("|");
  }

  function renderPanel(view, sessionId) {
    return view.Memo("ab-lab:panel", panelVersion(), () => {
      const d = state.data;
      const rootKids = [];

      // header: compact, without repeated subtitle
      const hdr = [
        dot(d ? (!d.enabled ? "text-faint" : d.paused ? "status-warning" : "status-success") : "text-faint", 8),
        ui.text(I18n.T("panel.title"), { size: 14, weight: "semibold", color: "text-strong", noWrap: true }),
        d ? ui.badge({ text: "v" + d.version, variant: "subtle" }) : null,
        ui.spacer({ grow: 1 }),
        d && d.dataDir
          ? ui.iconButton({
              key: "ab-lab:hdr-folder",
              icon: "folder",
              label: I18n.T("action.reveal"),
              size: "small",
              variant: "ghost",
              onPress: view.Handler(() => {
                try {
                  System.Reveal(d.dataDir);
                } catch {
                  /* ignore */
                }
              }),
            })
          : null,
        ui.iconButton({
          key: "ab-lab:hdr-refresh",
          icon: "refresh",
          label: I18n.T("action.refresh"),
          size: "small",
          variant: "ghost",
          disabled: state.loading,
          onPress: view.Handler(() => refresh(sessionId, true)),
        }),
      ];
      rootKids.push(ui.row({ w: "full", gap: 6, align: "center" }, hdr.filter(Boolean)));

      // error banner
      if (state.error) {
        const errKids = [
          ui.text(I18n.T("error.title"), { size: 12, weight: "semibold", color: "status-danger" }),
          ui.text(short(state.error, 300), { size: 11, color: "text-weak", wrap: true }),
        ];
        if (!d) errKids.push(ui.text(I18n.T("error.offlineHint"), { size: 11, color: "text-faint", wrap: true }));
        errKids.push(
          ui.button({
            key: "ab-lab:retry",
            text: I18n.T("action.retry"),
            icon: "refresh",
            variant: "outline",
            size: "small",
            onPress: view.Handler(() => refresh(sessionId, true)),
          }),
        );
        rootKids.push(ui.col({ w: "full", gap: 6, pad: 10, radius: 8, fill: d ? "status-warning-bg" : "status-danger-bg" }, errKids));
      }

      if (!d || !d.block || !d.config) {
        if (!state.error) rootKids.push(ui.text(I18n.T("status.loading"), { size: 12, color: "text-weak" }));
        rootKids.push(ui.text("AB Lab · contract 1.22 · RPC " + RPC_ID, { size: 10, color: "text-faint", wrap: true }));
        return ui.col({ w: "full", gap: 10, pad: 12, fill: "bg-base", scrollY: true }, rootKids);
      }

      const tabsNode = ui.tabs({
        items: [
          { id: "overview", label: I18n.T("tab.overview") },
          { id: "result", label: I18n.T("tab.result") },
          { id: "settings", label: I18n.T("tab.settings") },
        ],
        value: state.tab,
        variant: "pill",
        size: "small",
        onChange: view.Handler((ev) => setTab(ev && ev.value)),
      });
      const topArms = d.config && Array.isArray(d.config.testedPlugins) && d.config.testedPlugins.length ? armButtons(d, view, sessionId, false) : [];
      if (topArms.length) {
        // Two compact arm buttons A / B sit right of the tabs in the panel header row.
        rootKids.push(
          ui.row({ w: "full", gap: 6, align: "center" }, [
            ui.col({ grow: 1, shrink: true, minW: 0 }, [tabsNode]),
            ...topArms,
          ]),
        );
        rootKids.push(...feedback("top"));
      } else {
        rootKids.push(tabsNode);
      }

      if (state.tab === "result") rootKids.push(renderResult(d, view, sessionId));
      else if (state.tab === "settings") rootKids.push(renderSettings(d, view, sessionId));
      else rootKids.push(renderOverview(d, view, sessionId));

      rootKids.push(ui.text("AB Lab " + d.version + " · RPC " + RPC_ID + " v" + d.rpcVersion + " · data v" + d.dataVersion, { size: 10, color: "text-faint", wrap: true }));

      return ui.col({ w: "full", gap: 10, pad: 12, fill: "bg-base", scrollY: true }, rootKids);
    });
  }

  // ---------- contributions ----------

  ctx.AddSlot({ id: CHIP_SLOT, at: "session.header", order: 1, render: (view, props) => renderChip(view, props) });

  ctx.AddPanel({
    id: PANEL_ID,
    title: I18n.T("panel.tab"),
    description: I18n.T("panel.subtitle"),
    width: 470,
    first: true,
    fallback: true,
    mobile: { title: I18n.T("panel.tab"), order: 0, kind: "drawer" },
    render: (view, props) => renderPanel(view, props && props.sessionId),
  });

  ctx.AddCommand({
    id: "open",
    title: I18n.T("panel.title"),
    description: I18n.T("panel.subtitle"),
    keywords: "ab lab a/b замер эксперимент плагины оптимизация",
    run: () => openPanel(),
  });

  // ---------- lifecycle ----------

  function schedulePoll() {
    if (disposed) return;
    pollHandle = task.delay(POLL_SECONDS, () => {
      pollHandle = null;
      if (disposed) return;
      if (windowShown && serverUp && !state.loading) refresh(null, false);
      schedulePoll();
    });
  }

  I18n.Changed.Connect(() => triggerChange());
  Theme.Changed.Connect(() => triggerChange());

  try {
    Sessions.RoutedChanged.Connect(() => {
      routeEpoch++;
      actionSeq++;
      state.report = null;
      state.formDirty = false;
      state.formError = "";
      state.actionError = "";
      state.actionCard = "";
      state.noticeKey = "";
      state.busy = "";
      state.confirmStop = false;
      state.copied = false;
      refresh(null, true);
      triggerChange();
    });
  } catch {
    /* optional */
  }
  try {
    Server.Connected.Connect((up) => {
      serverUp = up !== false;
      if (serverUp) refresh(null, false);
      triggerChange();
    });
  } catch {
    /* optional */
  }
  try {
    App.VisibilityChanged.Connect((shown) => {
      windowShown = shown !== false;
      if (windowShown) refresh(null, false);
      triggerChange();
    });
  } catch {
    /* optional */
  }

  ctx.Disposing.Connect(() => {
    disposed = true;
    if (pollHandle != null) {
      try {
        task.cancel(pollHandle);
      } catch {
        /* already settled */
      }
      pollHandle = null;
    }
  });

  task.defer(() => {
    refresh(null, true);
    schedulePoll();
  });
});
