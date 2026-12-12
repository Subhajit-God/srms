(function () {
  const $ = id => document.getElementById(id);
  function say(el, cls, text) { el.replaceChildren(); if (!text) return; const d = document.createElement("div"); d.className = "msg " + cls; d.textContent = text; el.appendChild(d); }
  const h = (tag, attrs, ...kids) => { const e = document.createElement(tag); Object.entries(attrs || {}).forEach(([k, v]) => { if (k === "text") e.textContent = v; else e.setAttribute(k, v); }); kids.flat().forEach(k => k !== null && k !== undefined && e.append(k)); return e; };
  const val = v => (v === null || v === undefined || v === "" ? "—" : String(v));
  async function init() {
    const r = await window.SRMS_API.call("public.info");
    if (!r.ok) { say($("chkMsg"), "info", r.error.message); return; }
    const s = r.data.school;
    if (s) { $("schoolName").textContent = s.name || "School"; $("schoolAddress").textContent = [s.address, s.district, s.state, s.pinCode].filter(Boolean).join(", "); document.title = (s.name || "School") + " — Results"; if (s.logo && /^data:image\/(png|jpeg);base64,/.test(s.logo)) { const im = document.createElement("img"); im.src = s.logo; im.alt = "School logo"; im.style.cssText = "height:64px;background:#fff;border-radius:8px;padding:4px;margin-bottom:8px"; $("schoolName").before(im); } }
    const pubs = r.data.publishedEvaluations || [];
    $("evl").replaceChildren();
    if (pubs.length) { const all = document.createElement("option"); all.value = "ALL"; all.textContent = "All Summative Evaluations"; $("evl").appendChild(all); pubs.forEach(e => { const o = document.createElement("option"); o.value = e.value; o.textContent = e.label; $("evl").appendChild(o); }); }
    else { const o = document.createElement("option"); o.value = ""; o.textContent = "No results published yet"; $("evl").appendChild(o); $("evl").disabled = true; $("go").disabled = true; say($("chkMsg"), "info", "Results have not been published yet. Please check back later."); }
    (r.data.classes || []).forEach(c => { const o = document.createElement("option"); o.value = c.value; o.textContent = c.label; $("cls").appendChild(o); });
    if (r.data.notices.length) { $("notices").textContent = ""; r.data.notices.forEach(n => { const d = document.createElement("div"); const t = document.createElement("strong"); t.textContent = n.title; const b = document.createElement("p"); b.textContent = n.body || ""; d.append(t, b); $("notices").appendChild(d); }); }
  }
  // Proof of work: find a counter so that SHA-256(challenge + ":" + counter) starts with d zero bits. Costs the visitor a moment; costs a guessing bot far more.
  async function solve(ch) {
    const enc = new TextEncoder();
    for (let i = 0; ; i++) {
      const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(ch.c + ":" + i)));
      let bits = 0; for (const b of buf) { if (b === 0) { bits += 8; continue; } bits += Math.clz32(b) - 24; break; }
      if (bits >= ch.d) return String(i);
    }
  }
  function resultCard(x) {
    const st = x.student, card = h("section", { class: "card result", "aria-label": x.evaluation.name + " result" });
    card.append(h("h2", { text: x.evaluation.name + " — " + x.academicYear }),
      h("p", {}, h("strong", { text: st.fullName }), " · Student ID " + st.studentId + " · Class " + st.className + (st.sectionName ? " " + st.sectionName : "") + " · Roll " + val(st.rollNo)),
      (st.fatherName || st.motherName) ? h("p", { class: "muted", text: [st.fatherName && "Father: " + st.fatherName, st.motherName && "Mother: " + st.motherName].filter(Boolean).join(" · ") }) : null);
    const hd = ["Subject", "Theory", "Practical", "Full marks", "Marks obtained", "Percentage", "Grade"];
    const rows = x.subjects.map(s => { const full = (s.fullTheory ? s.fullTheory : 0) + (s.fullPractical ? s.fullPractical : 0) || s.full; return h("tr", {}, h("td", { text: s.name }), h("td", { text: s.fullTheory === null ? "—" : val(s.theory) + " / " + s.fullTheory }), h("td", { text: s.fullPractical === null ? "—" : val(s.practical) + " / " + s.fullPractical }), h("td", { text: val(full) }), h("td", { text: val(s.obtained) }), h("td", { text: s.percentage === null ? "—" : s.percentage + "%" }), h("td", { text: val(s.grade) })); });
    card.append(h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, hd.map(t => h("th", { text: t })))), h("tbody", {}, rows))));
    card.append(h("p", {}, h("strong", { text: "Grand total: " }), x.total + " / " + x.fullMarks + "   ", h("strong", { text: "Percentage: " }), x.percentage + "%   ", h("strong", { text: "Overall grade: " }), val(x.grade), "   ", h("strong", { text: "Result: " }), x.status === "COMPLETE" ? "Result published" : x.status, x.rank ? "   Rank: " + x.rank + (x.rankIsTie ? " (shared)" : "") : ""));
    if (x.failReasons && x.failReasons.length) card.append(h("p", { class: "muted", text: x.failReasons.join("; ") }));
    if (x.remarks && x.remarks.length) card.append(h("p", {}, h("strong", { text: "Remarks: " }), x.remarks.join("; ")));
    card.append(h("p", { class: "muted", text: "Published " + String(x.publishedAt).slice(0, 10) }));
    return card;
  }
  // Optional Cloudflare Turnstile: only active when a site key is configured. Each token is single-use, so the widget is reset before every challenge.
  let tsId = null, tsWait = null;
  function captchaToken() {
    const key = window.TURNSTILE_SITE_KEY; if (!key) return Promise.resolve(undefined);
    return new Promise(resolve => {
      const finish = t => { if (tsWait) { const w = tsWait; tsWait = null; clearTimeout(w.timer); w.resolve(t); } };
      const start = () => {
        tsWait = { resolve, timer: setTimeout(() => finish(null), 90000) };
        if (tsId === null) tsId = window.turnstile.render("#captchaBox", { sitekey: key, callback: t => finish(t), "error-callback": () => finish(null), "expired-callback": () => {} });
        else window.turnstile.reset(tsId);
      };
      if (window.turnstile) { start(); return; }
      const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = start; s.onerror = () => resolve(null); document.head.append(s);
    });
  }
  async function newChallenge() {
    const tok = await captchaToken(); if (tok === null) return { ok: false, error: { message: "Verification could not be completed. Please refresh the page and try again." } };
    return window.SRMS_API.call("public.challenge", tok ? { captcha: tok } : {});
  }
  $("chk").addEventListener("submit", async ev => {
    ev.preventDefault(); $("results").replaceChildren();
    if (!$("sid").value.trim() || !$("dob").value || !$("cls").value) { say($("chkMsg"), "err", "Please fill in Student ID, Date of Birth and Class."); return; }
    $("go").disabled = true; say($("chkMsg"), "info", "Checking…");
    try {
      const c = await newChallenge(); if (!c.ok) { say($("chkMsg"), "err", c.error.message); return; }
      const pow = await solve(c.data);
      const r = await window.SRMS_API.call("public.checkResult", { studentId: $("sid").value.trim(), dob: $("dob").value, classId: $("cls").value, evaluation: $("evl").value || "ALL", challenge: c.data, pow: pow });
      if (!r.ok) { say($("chkMsg"), "err", r.error.message || "Details could not be verified or the result is unavailable."); return; }
      say($("chkMsg"), "ok", "Result found.");
      r.data.results.forEach(x => $("results").append(resultCard(x)));
      const pb = h("button", { type: "button", id: "printBtn", class: "secondary", text: "Print Result" }); pb.addEventListener("click", () => window.print());
      const dl = h("button", { type: "button", id: "pdfBtn", class: "secondary", text: "Download Result PDF" }), dm = h("span", { role: "status" });
      dl.addEventListener("click", async () => { dl.disabled = true; dm.textContent = "Preparing PDF…"; try { const c2 = await newChallenge(); if (!c2.ok) { dm.textContent = c2.error.message; return; } const pw = await solve(c2.data); const x = await window.SRMS_API.call("public.resultPdf", { studentId: $("sid").value.trim(), dob: $("dob").value, classId: $("cls").value, evaluation: $("evl").value || "ALL", challenge: c2.data, pow: pw }); if (!x.ok) { dm.textContent = x.error.message || "The PDF is not available."; return; } const bin = atob(x.data.base64), arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([arr], { type: "application/pdf" })), l = h("a", { href: u, download: x.data.fileName }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); dm.textContent = "Downloaded."; } catch (e) { dm.textContent = "Something went wrong. Please try again."; } finally { dl.disabled = false; } });
      $("results").append(h("p", { class: "noprint" }, pb, " ", dl, " ", dm));
    } catch (e) { say($("chkMsg"), "err", "Something went wrong. Please try again."); }
    finally { $("go").disabled = false; }
  });
  init();
})();
