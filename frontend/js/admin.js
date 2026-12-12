(function () {
  const $ = id => document.getElementById(id);
  const api = window.SRMS_API;
  // Session token is kept in memory only (never localStorage/URL). A page refresh means signing in again.
  let session = null, stage1 = null, mode = null, resetToken = null;

  function say(el, cls, text) { el.replaceChildren(); if (!text) return; const d = document.createElement("div"); d.className = "msg " + cls; d.textContent = text; el.appendChild(d); }
  function show(id) { ["vGoogle", "vSecond", "vApp"].forEach(v => $(v).classList.toggle("hidden", v !== id)); }

  // Reset link: admin.html#reset=<token>; remove it from the address bar immediately.
  const m = location.hash.match(/reset=([a-f0-9]+)/);
  if (m) { resetToken = m[1]; history.replaceState(null, "", location.pathname); }

  function initGoogle() {
    const cfg = window.SRMS_CONFIG;
    if (!cfg.GOOGLE_CLIENT_ID || !cfg.API_URL) { say($("m1"), "err", "Set API_URL and GOOGLE_CLIENT_ID in js/config.js."); return; }
    if (!window.google || !google.accounts) { setTimeout(initGoogle, 300); return; }
    google.accounts.id.initialize({ client_id: cfg.GOOGLE_CLIENT_ID, callback: onGoogle, auto_select: false });
    google.accounts.id.renderButton($("gBtn"), { theme: "outline", size: "large", text: "signin_with" });
    if (resetToken) say($("m1"), "info", "Sign in with Google to continue your password reset.");
  }

  async function onGoogle(resp) {
    say($("m1"), "info", "Verifying…");
    const r = await api.call("auth.googleLogin", { idToken: resp.credential });
    if (!r.ok) { say($("m1"), "err", r.error.message); return; }
    stage1 = r.data.stage1Token; $("who").textContent = "Signed in with Google as " + r.data.email;
    if (resetToken) setMode("reset"); else setMode(r.data.state === "NEEDS_REGISTRATION" ? "register" : "login");
    show("vSecond");
  }

  function setMode(md) {
    mode = md; say($("m2"), "", ""); $("pw").value = $("pw2").value = $("key").value = "";
    const reg = md === "register", rst = md === "reset";
    $("h2").textContent = reg ? "Create the administrator account" : rst ? "Set a new password" : "Step 2 of 2";
    $("pwLabel").textContent = reg || rst ? "New password" : "Password";
    $("pw").autocomplete = reg || rst ? "new-password" : "current-password";
    $("pw2Row").classList.toggle("hidden", !(reg || rst));
    $("keyRow").classList.toggle("hidden", rst);
    $("forgot").classList.toggle("hidden", md !== "login");
    $("hint").textContent = reg ? "Only available while no administrator exists. Requires the secret key stored in the Apps Script project. Minimum 10 characters with upper-case, lower-case and a digit."
      : rst ? "Choose a new password. The link you used works once." : "Enter your password and the secret key from the Apps Script project.";
    $("submit2").textContent = reg ? "Create account" : rst ? "Reset password" : "Sign in";
  }

  $("f2").addEventListener("submit", async ev => {
    ev.preventDefault();
    const pw = $("pw").value, key = $("key").value;
    if ((mode === "register" || mode === "reset") && pw !== $("pw2").value) { say($("m2"), "err", "Passwords do not match."); return; }
    $("submit2").disabled = true; say($("m2"), "info", "Please wait…");
    let r;
    if (mode === "login") r = await api.call("auth.login", { stage1Token: stage1, password: pw, secretKey: key });
    else if (mode === "register") r = await api.call("auth.register", { stage1Token: stage1, password: pw, secretKey: key });
    else r = await api.call("auth.resetPassword", { stage1Token: stage1, resetToken: resetToken, newPassword: pw });
    $("submit2").disabled = false;
    if (!r.ok) { say($("m2"), "err", r.error.message); return; }
    if (mode === "login") { session = r.data.sessionToken; startApp(); return; }
    resetToken = null; stage1 = null; show("vGoogle");
    say($("m1"), "ok", mode === "register" ? "Account created. Sign in again with Google." : "Password updated. Sign in again with Google.");
  });

  $("forgot").addEventListener("click", async () => {
    if (!$("key").value) { say($("m2"), "err", "Enter the secret key first; a reset link will be emailed to the administrator address."); return; }
    say($("m2"), "info", "Sending…");
    const r = await api.call("auth.forgotStart", { stage1Token: stage1, secretKey: $("key").value });
    say($("m2"), r.ok ? "ok" : "err", r.ok ? "A reset link has been emailed to the administrator address. It expires in 30 minutes." : r.error.message);
  });
  $("back").addEventListener("click", () => { stage1 = null; show("vGoogle"); });

  /* ----- app shell ----- */
  // Union of DESIGN.md and long-prompt navigation. Only built modules are enabled; the rest are visibly disabled, not fake.
  const NAV = [
    ["dashboard", "Dashboard", true], ["students", "Students", true], ["classes", "Classes & Subjects", true], ["evaluations", "Evaluation Setup", true], ["attendance", "Attendance", true],
    ["exams", "Examinations", true], ["scripts", "Answer Scripts", true], ["teachers", "Teacher Tracker", true], ["marks", "Marks Entry", true], ["results", "Results & Grading", true], ["ranking", "Ranking & Merit List", true], ["missing", "Missing Marks", true], ["analytics", "Analytics", true],
    ["health", "Result Health Check", true], ["notices", "Notices & Calendar", true], ["documents", "Physical Registers & Reports"],
    ["deploy", "Deployment", true], ["remarks", "Remarks", true], ["audit", "Audit Log", true], ["year", "Academic Year", true], ["backup", "Backup & Restore", true], ["notify", "Notifications", true], ["settings", "Settings", true]
  ];
  function startApp() {
    show("vApp"); const side = $("side"); side.replaceChildren();
    NAV.forEach(n => { const b = document.createElement("button"); b.textContent = n[1]; b.dataset.k = n[0]; b.disabled = !n[2];
      if (!n[2]) { const s = document.createElement("span"); s.className = "badge"; s.textContent = "not built yet"; b.appendChild(s); }
      else { b.addEventListener("click", () => open(n[0])); }
      side.appendChild(b); });
    open("dashboard");
  }
  function applyTheme(t) { if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t); else document.documentElement.removeAttribute("data-theme"); }
  function sessionEnded() { session = null; show("vGoogle"); say($("m1"), "info", "Session ended. Please sign in again."); }
  // Every admin call carries the session token; the server decides whether it is valid.
  async function call(action, params) {
    const r = await api.call(action, Object.assign({}, params, { sessionToken: session }));
    if (!r.ok && r.error.code === "UNAUTHORIZED") sessionEnded();
    return r;
  }
  async function open(k) {
    $("side").classList.remove("open");
    document.querySelectorAll("#side button").forEach(b => b.removeAttribute("aria-current"));
    const btn = document.querySelector('#side button[data-k="' + k + '"]'); if (btn) btn.setAttribute("aria-current", "page");
    const page = $("page"); page.replaceChildren();
    $("pageTitle").textContent = (NAV.find(n => n[0] === k) || [0, "Dashboard"])[1];
    if (k !== "dashboard") { await window.PAGES[k]({ root: page, call: call, api: api, session: () => session, applyTheme: applyTheme }); return; }
    const r = await call("admin.dashboard");
    if (!r.ok) { if (r.error.code !== "UNAUTHORIZED") page.textContent = r.error.message; return; }
    const c = document.createElement("div"); c.className = "card";
    const h = document.createElement("h2"); h.textContent = "System status"; c.appendChild(h);
    const p = document.createElement("p"); p.textContent = "Signed in as " + r.data.adminEmail + ". Database schema version " + r.data.schemaVersion + ".";
    c.appendChild(p);
    const q = document.createElement("p"); q.className = "muted"; q.textContent = "Built so far: administrator sign-in, school profile & settings, academic years, classes & subjects, students (with Excel import/export), evaluation setup, digital marks entry, Excel marks import/export, result calculation, ranking & merit lists, attendance, missing-marks alerts, result health check, analytics. Other modules unlock in the menu as they are completed.";
    c.appendChild(q); page.appendChild(c);
    const al = await call("missing.alerts", {});
    if (al.ok && al.data.alerts.length) { const ac = document.createElement("div"); ac.className = "card"; ac.id = "dashAlerts"; const ah = document.createElement("h2"); ah.textContent = "Marks alerts"; ac.appendChild(ah);
      al.data.alerts.forEach(x => { const m = document.createElement("div"); m.className = "msg " + (x.severity === "CRITICAL" ? "err" : "info"); m.textContent = x.evaluation + ": " + x.message; ac.appendChild(m); });
      const go = document.createElement("button"); go.className = "secondary"; go.textContent = "Open Missing Marks"; go.addEventListener("click", () => open("missing")); ac.appendChild(go); page.appendChild(ac); }
    const st = await call("settings.get"); if (st.ok) applyTheme(st.data.settings.appearance.theme);
  }
  $("logout").addEventListener("click", async () => { if (session) await api.call("auth.logout", { sessionToken: session }); session = null; try { Object.keys(sessionStorage).filter(k => k.startsWith("srms.draft.")).forEach(k => sessionStorage.removeItem(k)); } catch (e) {} show("vGoogle"); say($("m1"), "ok", "Signed out."); });
  $("menuBtn").addEventListener("click", () => $("side").classList.toggle("open"));
  window.addEventListener("beforeunload", () => {});
  show("vGoogle"); initGoogle();
})();
