// Publish & Deployment + Remarks (stage 19). Publishing, correction and rollback each need password re-entry and a typed confirmation word.
(function () {
  const { h, msg, field, select, reauth } = window.UI;
  const save64 = (b64, name, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
  const td = v => h("td", { text: v === null || v === undefined || v === "" ? "—" : String(v) });
  const table = (heads, rows) => h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { text: x })))), h("tbody", {}, rows)));

  async function picker(ctx, onChange, withClass) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return null; } const years = yr.data.years;
    if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return null; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), esel = select([], ""), csel = select([], ""); let classes = [];
    const bar = h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "dp_y"), field("Evaluation", esel, "dp_e"), withClass ? field("Class", csel, "dp_c") : null)); ctx.root.append(bar);
    async function loadYear(first) { const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]); esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name + " (" + e.status.toLowerCase() + ")" }))); classes = cr.ok ? cr.data.classes : []; csel.replaceChildren(...classes.map(c => h("option", { value: c.id, text: "Class " + c.name }))); if (first !== true) onChange(); }
    ysel.addEventListener("change", loadYear); [esel, csel].forEach(x => x.addEventListener("change", () => onChange())); await loadYear(true);
    return { ysel, esel, csel };
  }

  async function deploy(ctx) {
    const box = h("div", { "aria-live": "polite" }), area = h("div"); let pk;
    async function load(note) {
      area.replaceChildren(); if (note) box.replaceChildren(msg("ok", note)); if (!pk.esel.value) { area.append(msg("info", "This year has no evaluations yet.")); return; }
      const r = await ctx.call("publish.status", { evaluationId: pk.esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      const state = d.correctionOpen ? "Correction open — the published version stays visible until you publish the corrections." : d.published ? "Published (version " + d.currentVersion + ")" : "Not published (draft)";
      area.append(h("div", { class: "card" }, h("h2", { text: d.evaluation.name }), h("p", {}, h("strong", { text: "Status: " }), state), !d.activeYear ? msg("info", "Only the active academic year can be published or rolled back.") : null,
        h("p", {}, "Health check: ", h("strong", { text: d.health.verdict }), " — " + d.health.counts.CRITICAL + " critical, " + d.health.counts.WARNING + " warning(s), " + d.health.studentsChecked + " student(s) checked."), d.health.issues.length ? h("ul", {}, d.health.issues.map(x => h("li", { text: x.severity + (x.className ? " (Class " + x.className + ")" : "") + ": " + x.message + " [" + x.count + "]" }))) : null));
      if (d.published && d.pendingChanges) area.append(h("div", { class: "card" }, h("h3", { text: "Changes not yet published" }), h("p", { text: d.pendingChanges.changed + " student(s) differ from the published version; " + d.pendingChanges.unchanged + " unchanged." }),
        d.pendingChanges.sample && d.pendingChanges.sample.length ? table(["Student", "Change", "Subjects changed"], d.pendingChanges.sample.map(x => h("tr", {}, td(x.studentId), td(x.kind), td((x.subjectsChanged || []).join(", "))))) : null));
      const acts = h("div", { class: "actions" });
      if (!d.published && d.activeYear) acts.append(h("button", { id: "dpPublish", text: "Publish results…", disabled: !d.canPublish, onclick: () => publishDlg(d, false) }));
      if (d.published && !d.correctionOpen) acts.append(h("button", { id: "dpCorrect", class: "secondary", text: "Open a correction…", onclick: correctDlg }));
      if (d.correctionOpen) { acts.append(h("button", { id: "dpPublish", text: "Publish corrections…", disabled: !d.canPublish, onclick: () => publishDlg(d, true) }), h("button", { class: "secondary", text: "Cancel correction", onclick: cancelCorr })); }
      if (d.published && d.activeYear) acts.append(h("button", { id: "dpRollback", class: "danger", text: "Rollback…", onclick: rollbackDlg }));
      if (d.published) acts.append(h("button", { class: "secondary", text: "Download all result PDFs", onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("publish.pdf", { evaluationId: pk.esel.value }); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName, "application/pdf"); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + " (" + x.data.pages + " page(s)). Keep it private." + ((x.data.warnings || []).length ? " " + x.data.warnings.join(" ") : ""))); } else box.replaceChildren(msg("err", x.error.message)); } }));
      area.append(h("div", { class: "card" }, h("h3", { text: "Actions" }), acts, !d.canPublish && !d.published ? h("p", { class: "muted", text: "Publishing is blocked until every critical problem in the health check is fixed." }) : null));
      area.append(h("div", { class: "card" }, h("h3", { text: "Deployment history" }), (d.history || []).length ? table(["When", "Who", "Action", "Version", "Reason"], d.history.map(x => h("tr", {}, td(String(x.timestamp).slice(0, 16).replace("T", " ")), td(x.actor), td(x.action), td(x.version), td(x.reason)))) : h("p", { class: "muted", text: "Nothing has been published yet." })));
    }
    function typed(title, intro, word, extra, onGo) {
      const inp = h("input", { id: "dpWord", autocomplete: "off" }), err = h("div"), dlg = h("dialog", {}, h("h2", { text: title }), h("p", { text: intro }), extra ? extra.node : null, h("label", { for: "dpWord", text: "Type " + word + " to confirm" }), inp, err,
        h("div", { class: "actions" }, h("button", { id: "dpGo", text: "Confirm", onclick: async ev => { if (inp.value !== word) { err.replaceChildren(msg("err", "Type " + word + " exactly.")); return; } if (!(await reauth(ctx.api, ctx.session))) return; ev.target.disabled = true; const x = await onGo(); ev.target.disabled = false; if (x.ok) { dlg.close(); dlg.remove(); load(x.note); } else err.replaceChildren(msg("err", x.error.message)); } }), h("button", { class: "secondary", text: "Cancel", onclick: () => { dlg.close(); dlg.remove(); } })));
      document.body.append(dlg); dlg.showModal(); inp.focus(); return dlg;
    }
    function publishDlg(d, correction) {
      const ack = h("input", { type: "checkbox", id: "dpAck" }), hasW = d.health.counts.WARNING > 0, extra = hasW ? { node: h("p", {}, h("label", {}, ack, " I have read the " + d.health.warnings + " warning(s) in the health check and want to publish anyway.")) } : null;
      typed(correction ? "Publish corrections" : "Publish results", correction ? "Corrected results replace the current public version. Earlier QR codes will show that a corrected version exists." : "Students will be able to see these results on the public page. Marks become locked.", "PUBLISH", extra,
        async () => { const x = await ctx.call("publish.run", { evaluationId: pk.esel.value, confirm: "PUBLISH", acknowledgeWarnings: hasW ? ack.checked : false }); if (x.ok) x.note = "Published version " + x.data.version + " (" + x.data.snapshots + " result(s))."; return x; });
    }
    function correctDlg() { const reason = h("textarea", { id: "dpReason", rows: 3, maxlength: 300, "aria-label": "Reason" }); const dlg = h("dialog", {}, h("h2", { text: "Open a correction" }), h("p", { text: "The published results stay visible while you correct marks. Give a reason (at least 10 characters); it is recorded." }), reason, h("div", { id: "dpErr" }),
      h("div", { class: "actions" }, h("button", { id: "dpGo", text: "Open correction", onclick: async () => { if (!(await reauth(ctx.api, ctx.session))) return; const x = await ctx.call("publish.beginCorrection", { evaluationId: pk.esel.value, reason: reason.value }); if (x.ok) { dlg.close(); dlg.remove(); load("Correction opened. Marks and remarks can now be edited."); } else dlg.querySelector("#dpErr").replaceChildren(msg("err", x.error.message)); } }), h("button", { class: "secondary", text: "Cancel", onclick: () => { dlg.close(); dlg.remove(); } }))); document.body.append(dlg); dlg.showModal(); reason.focus(); }
    async function cancelCorr() { const x = await ctx.call("publish.cancelCorrection", { evaluationId: pk.esel.value }); if (x.ok) load("Correction cancelled."); else box.replaceChildren(msg("err", x.error.message)); }
    function rollbackDlg() { const reason = h("textarea", { id: "dpRbReason", rows: 3, maxlength: 300, "aria-label": "Reason" }); typed("Rollback published results", "Results disappear from the public page and their QR codes show as withdrawn. Marks, students and history are kept. Give a reason (at least 5 characters).", "ROLLBACK", { node: reason },
      async () => { const x = await ctx.call("publish.rollback", { evaluationId: pk.esel.value, confirm: "ROLLBACK", reason: reason.value }); if (x.ok) x.note = "Results rolled back and withdrawn from the public page."; return x; }); }
    ctx.root.append(h("h1", { text: "Publish & Deployment" }), box); pk = await picker(ctx, () => load(), false); if (pk) { ctx.root.append(area); await load(); }
  }

  async function remarks(ctx) {
    const box = h("div", { "aria-live": "polite" }), area = h("div"); let pk;
    async function load() {
      area.replaceChildren(); box.replaceChildren(); if (!pk.esel.value || !pk.csel.value) { area.append(msg("info", "This year needs classes and evaluations first.")); return; }
      const r = await ctx.call("remarks.list", { evaluationId: pk.esel.value, classId: pk.csel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      if (d.locked) area.append(msg("info", "These results are published, so remarks are locked. Open a correction to change them."));
      area.append(h("p", { class: "muted", text: "Up to " + d.max + " short remarks per student, plain text. They appear on the result. Choose a suggested remark or write your own." }));
      d.students.forEach(s => {
        const sel = select([["", "Suggested remark…"]].concat(d.predefined.map(x => [x, x])), ""), custom = h("input", { maxlength: 200, "aria-label": "Custom remark for " + s.fullName, placeholder: "Or write a remark" }), out = h("div");
        const add = async text => { if (!text) return; const x = await ctx.call("remarks.save", { evaluationId: pk.esel.value, studentId: s.studentId, remark: text }); if (x.ok) load(); else out.replaceChildren(msg("err", x.error.message)); };
        area.append(h("div", { class: "card", "data-student": s.studentId }, h("strong", { text: s.rollNo + ". " + s.fullName + " (" + s.studentId + ")" }),
          h("ul", {}, s.remarks.map(m => h("li", {}, m.remark + " ", d.locked ? null : h("button", { class: "secondary", text: "Remove", "aria-label": "Remove remark: " + m.remark, onclick: async () => { const x = await ctx.call("remarks.delete", { evaluationId: pk.esel.value, remarkId: m.remarkId }); if (x.ok) load(); else out.replaceChildren(msg("err", x.error.message)); } })))),
          d.locked ? null : h("div", { class: "actions" }, sel, h("button", { class: "secondary", text: "Add", onclick: () => add(sel.value) }), custom, h("button", { class: "secondary", text: "Add custom", onclick: () => add(custom.value.trim()) })), out));
      });
    }
    ctx.root.append(h("h1", { text: "Remarks" }), box); pk = await picker(ctx, load, true); if (pk) { ctx.root.append(area); await load(); }
  }
  window.PAGES.deploy = deploy; window.PAGES.remarks = remarks;
})();
