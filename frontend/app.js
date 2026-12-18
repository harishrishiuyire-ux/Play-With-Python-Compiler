const $ = (id) => document.getElementById(id);

// ---------- Talking to the API

async function api(path, method = "GET", body) {
  let response, data;
  try {
    response = await fetch("/api" + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body && JSON.stringify(body),
    });
    data = await response.json();
  } catch {
    throw new Error("Can't reach the server. Check your connection, then try again in a minute.");
  }
  if (response.ok) return data;
  let message = data.detail;
  if (Array.isArray(message)) message = message[0].msg.replace(/^Value error, /, "");
  const error = new Error(message || "The server had a problem. Try again in a minute.");
  error.status = response.status;
  if (response.status === 401 && user) showLogin("Your session ended. Log in again. Your code is still here.");
  throw error;
}

// ---------- Log in

let user = null;
let creating = false;

function show(view) {
  for (const id of ["loading", "login", "app"]) $(id).hidden = id !== view;
}

function setMode(create) {
  creating = create;
  $("name-row").hidden = $("password-hint").hidden = !create;
  $("auth-title").textContent = create ? "Create your account" : "Log in to start coding";
  $("auth-submit").textContent = create ? "Create account" : "Log in";
  $("switch-text").textContent = create ? "Already have an account?" : "New here?";
  $("switch").textContent = create ? "Log in" : "Create an account";
  $("password").autocomplete = create ? "new-password" : "current-password";
  $("auth-error").textContent = "";
}

function showLogin(message = "") {
  user = null;
  stopPython();
  setMode(false);
  $("password").value = "";
  $("auth-error").textContent = message;
  show("login");
  api("/config").then((config) => { $("google").hidden = $("or").hidden = !config.google; }).catch(() => {});
}

// Reasons the API sends people back from Google without logging them in.
const GOOGLE_PROBLEMS = {
  "google-cancelled": "Google sign-in was cancelled.",
  "google-failed": "Google couldn't log you in. Try again, or use your email.",
  "google-off": "Google sign-in isn't set up on this site yet. Use your email.",
};

$("switch").onclick = () => { setMode(!creating); $(creating ? "name" : "email").focus(); };

$("auth-form").onsubmit = async (event) => {
  event.preventDefault();
  const button = $("auth-submit");
  const body = { email: $("email").value, password: $("password").value };
  if (creating) body.name = $("name").value;
  $("auth-error").textContent = "";
  if (!body.email || !body.password) {
    $("auth-error").textContent = "Enter your email and password.";
    return;
  }
  const label = button.textContent;
  button.disabled = true;
  button.textContent = creating ? "Creating account…" : "Logging in…";
  const slow = setTimeout(() => { button.textContent = "Waking the server, up to a minute…"; }, 4000);
  try {
    openApp(await api(creating ? "/signup" : "/login", "POST", body));
  } catch (error) {
    $("auth-error").textContent = error.message;
  } finally {
    clearTimeout(slow);
    button.disabled = false;
    button.textContent = label;
  }
};

$("logout").onclick = async () => {
  if (!okToLeave()) return;
  try {
    await api("/logout", "POST");
  } catch (error) {
    note(error.message);
    return;
  }
  clean = true;
  location.reload();
};

// ---------- Editor

let editor;
let current = { id: null, example: null };
let clean = true;
let badLine = null;

function note(text) { $("saved").textContent = text; }

function changed() {
  if (!user) return;
  clean = false;
  note("Not saved");
}

function clearBadLine() {
  if (badLine !== null) editor.removeLineClass(badLine, "background", "bad-line");
  badLine = null;
}

function okToLeave() {
  return clean || confirm("This program has changes you haven't saved. Leave without saving?");
}

function load(title, code, source) {
  if (running) halt("Stopped");
  clearBadLine();
  editor.setValue(code);
  editor.clearHistory();
  $("title").value = title;
  current = { id: null, example: null, ...source };
  clean = true;
  note("");
  clearScreen();
  markCurrent();
  closeMenu();
}

function makeEditor() {
  editor = CodeMirror($("editor"), {
    mode: "python", lineNumbers: true, indentUnit: 4, matchBrackets: true,
    autoCloseBrackets: true, styleActiveLine: true,
    inputStyle: "contenteditable",
    screenReaderLabel: "Python code. Press Escape, then Tab, to leave the editor.",
    extraKeys: {
      Tab: (cm) => cm.somethingSelected() ? cm.indentSelection("add") : cm.execCommand("insertSoftTab"),
      "Shift-Tab": (cm) => cm.indentSelection("subtract"),
      Esc: () => $("save").focus(),
      "Ctrl-/": "toggleComment", "Cmd-/": "toggleComment",
    },
  });
  editor.on("change", () => { clearBadLine(); changed(); });
  $("title").oninput = changed;
}

addEventListener("beforeunload", (event) => { if (!clean) event.preventDefault(); });

addEventListener("keydown", (event) => {
  if (!user || !(event.ctrlKey || event.metaKey)) return;
  if (event.key === "Enter") { event.preventDefault(); $("run").click(); }
  if (event.key.toLowerCase() === "s") { event.preventDefault(); $("save").click(); }
});

// ---------- Programs and examples

let mine = [];

function row(title, open) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.className = "open";
  button.textContent = button.title = title;
  button.onclick = open;
  item.append(button);
  return item;
}

function drawMine() {
  $("mine").replaceChildren(...mine.map((program) => {
    const item = row(program.title, async () => {
      if (!okToLeave()) return;
      try {
        const full = await api("/programs/" + program.id);
        load(full.title, full.code, { id: full.id });
      } catch (error) { note(error.message); }
    });
    item.dataset.key = "p" + program.id;
    const drop = document.createElement("button");
    drop.className = "drop";
    drop.textContent = "Delete";
    drop.setAttribute("aria-label", "Delete " + program.title);
    drop.onclick = async () => {
      if (!confirm(`Delete "${program.title}"? This can't be undone.`)) return;
      try {
        await api("/programs/" + program.id, "DELETE");
        mine = mine.filter((p) => p !== program);
        if (current.id === program.id) { current.id = null; clean = false; note("Not saved"); }
        drawMine();
      } catch (error) { note(error.message); }
    };
    item.append(drop);
    return item;
  }));
  $("mine-empty").hidden = mine.length > 0;
  markCurrent();
}

function drawExamples() {
  for (const { group, items } of EXAMPLES) {
    const heading = document.createElement("h3");
    heading.textContent = group;
    const list = document.createElement("ul");
    for (const example of items) {
      const item = row(example.title, () => {
        if (okToLeave()) load(example.title, example.code, { example: example.title });
      });
      item.dataset.key = "e" + example.title;
      list.append(item);
    }
    $("examples").append(heading, list);
  }
}

function markCurrent() {
  const key = current.id ? "p" + current.id : "e" + current.example;
  for (const item of document.querySelectorAll(".side li")) {
    const on = item.dataset.key === key;
    item.classList.toggle("on", on);
    if (on) item.firstChild.setAttribute("aria-current", "true");
    else item.firstChild.removeAttribute("aria-current");
  }
}

$("new").onclick = () => { if (okToLeave()) { load("Untitled program", "", {}); editor.focus(); } };

$("save").onclick = async () => {
  const title = $("title").value.trim() || "Untitled program";
  const code = editor.getValue();
  $("title").value = title;
  $("save").disabled = true;
  note("Saving…");
  try {
    const saved = current.id
      ? await api("/programs/" + current.id, "PUT", { title, code })
      : await api("/programs", "POST", { title, code });
    current = { id: saved.id, example: null };
    mine = [saved, ...mine.filter((p) => p.id !== saved.id)];
    drawMine();
    // Typing may have continued while the save was on its way.
    clean = editor.getValue() === code && $("title").value === title;
    note(clean ? "Saved" : "Not saved");
  } catch (error) {
    clean = false;
    if (error.status === 404) current.id = null;
    note(error.message);
  } finally {
    $("save").disabled = false;
  }
};

$("download").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([editor.getValue()], { type: "text/x-python" }));
  link.download = ($("title").value.trim().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "") || "program") + ".py";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

function closeMenu() {
  $("side").classList.remove("show");
  $("menu").setAttribute("aria-expanded", "false");
}
$("menu").onclick = () => $("menu").setAttribute("aria-expanded", $("side").classList.toggle("show"));

// ---------- Running Python

const MAX_OUTPUT = 300_000;
const shared = self.crossOriginIsolated ? new SharedArrayBuffer(8 + 65536) : null;
let python = null;
let ready = false;
let running = false;
let printed = 0;
let pending = [];
let drawing = false;

function startPython() {
  ready = false;
  $("run").disabled = true;
  $("version").textContent = "Starting Python…";
  python = new Worker("worker.js", { type: "module" });
  python.onmessage = onPython;
  python.onerror = () => failed();
  python.postMessage({ type: "start", shared });
}

function stopPython() {
  if (python) python.terminate();
  python = null;
  ready = false;
  setRunning(false);
}

function failed() {
  stopPython();
  $("version").textContent = "Python didn't load. Reload the page.";
  $("run").disabled = true;
}

function setRunning(value) {
  running = value;
  $("run").hidden = value;
  $("stop").hidden = !value;
  if (!value) $("ask").hidden = true;
}

function result(text, kind = "") {
  $("result").textContent = text;
  $("result").className = "result " + kind;
}

function draw() {
  drawing = false;
  const screen = $("screen");
  const atEnd = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 60;
  for (const { stream, text } of pending) {
    const last = $("out").lastChild;
    if (last && last.className === stream) last.firstChild.appendData(text);
    else {
      const span = document.createElement("span");
      span.className = stream;
      span.append(text);
      $("out").append(span);
    }
  }
  pending = [];
  if (atEnd) screen.scrollTop = screen.scrollHeight;
}

function print(stream, text) {
  if (!text) return;
  const last = pending.at(-1);
  if (last && last.stream === stream) last.text += text;
  else pending.push({ stream, text });
  if (!drawing) { drawing = true; requestAnimationFrame(draw); }
}

function clearScreen() {
  pending = [];
  $("out").replaceChildren();
  $("idle").hidden = false;
  result("");
}

function onPython({ data }) {
  if (data.type === "ready") {
    ready = true;
    $("run").disabled = false;
    $("version").textContent = "Python " + data.version;
  } else if (data.type === "failed") {
    console.error(data.text);
    failed();
  } else if (data.type === "output" && running) {
    printed += data.text.length;
    print(data.stream, data.text);
    if (printed > MAX_OUTPUT) halt("Stopped: too much output. Check for an endless loop.");
  } else if (data.type === "input") {
    draw();
    result("Waiting for your input");
    $("ask").hidden = false;
    $("answer").value = "";
    $("answer").focus();
    $("screen").scrollTop = $("screen").scrollHeight;
  } else if (data.type === "done") {
    setRunning(false);
    const time = data.ms < 1000 ? Math.max(1, Math.round(data.ms)) + " ms" : (data.ms / 1000).toFixed(1) + " s";
    if (data.ok) result("Finished in " + time, "good");
    else {
      result(data.line ? "Error on line " + data.line : "Error", "bad");
      if (data.line && data.line <= editor.lineCount()) {
        badLine = editor.addLineClass(data.line - 1, "background", "bad-line");
        editor.scrollIntoView({ line: data.line - 1, ch: 0 }, 60);
      }
    }
  } else if (data.type === "crashed") {
    print("err", data.text + "\n");
    halt("Python crashed and restarted");
  }
}

function halt(message) {
  stopPython();
  result(message, "bad");
  startPython();
}

$("run").onclick = () => {
  if (!ready || running) return;
  clearBadLine();
  clearScreen();
  $("idle").hidden = true;
  printed = 0;
  setRunning(true);
  result("Running…");
  python.postMessage({ type: "run", code: editor.getValue() });
};
$("stop").onclick = () => halt("Stopped");
$("clear").onclick = () => { if (!running) clearScreen(); else { pending = []; $("out").replaceChildren(); } };

$("ask").onsubmit = (event) => {
  event.preventDefault();
  const text = $("answer").value;
  const encoded = new TextEncoder().encode(text);
  const signal = new Int32Array(shared, 0, 2);
  new Uint8Array(shared, 8).set(encoded);
  signal[1] = encoded.length;
  print("typed", text + "\n");
  $("ask").hidden = true;
  result("Running…");
  Atomics.store(signal, 0, 1);
  Atomics.notify(signal, 0);
};

// ---------- Theme

function nameTheme() {
  $("theme").textContent = document.documentElement.dataset.theme === "dark" ? "Light theme" : "Dark theme";
}
$("theme").onclick = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch {}
  nameTheme();
};
nameTheme();

// ---------- Start

let lastUser = null;

async function openApp(account) {
  user = account;
  $("who").textContent = $("who").title = user.name;
  $("password").value = "";
  show("app");
  if (!editor) { makeEditor(); drawExamples(); }
  if (lastUser !== user.id) {
    mine = [];
    drawMine();
    const first = EXAMPLES[0].items[0];
    load(first.title, first.code, { example: first.title });
    lastUser = user.id;
  }
  editor.refresh();
  startPython();
  try {
    mine = await api("/programs");
    drawMine();
  } catch (error) { note(error.message); }
}

(async () => {
  const problem = GOOGLE_PROBLEMS[new URLSearchParams(location.search).get("login")] || "";
  if (location.search) history.replaceState(null, "", location.pathname);
  const slow = setTimeout(() => { $("loading").textContent = "Waking the server. This can take up to a minute…"; }, 4000);
  try {
    openApp(await api("/me"));
  } catch (error) {
    showLogin(error.status === 401 ? problem : error.message);
  } finally {
    clearTimeout(slow);
  }
})();
