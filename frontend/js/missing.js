// Missing marks monitor (stage 16) and Result Health Check. Read-only views; the only write is a review flag / follow-up note.
(function () {
  const { h, msg, field, select } = window.UI;
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const save64 = (b64, name, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
  const table = (heads, rows) => h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { text: x })))), h("tbody", {}, rows)));
  async function pickers(ctx, withClass) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return null; }
    const years = yr.data.years; if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return null; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), esel = select([], ""), csel = select([], ""), ssel = select([["", "All sections"]], ""), sub = select([["", "All subjects"]], ""), st = select([["", "Any submission status"], ["NOT_SUBMITTED", "Not submitted"], ["SUBMITTED", "Submitted"]], "");
    return { years, ysel, esel, csel, ssel, sub, st };
  }
  async function missing(ctx) {
    const P = await pickers(ctx); if (!P) return; const { ysel, esel, csel, ssel, sub, st } = P; let classes = [], cols = [];
    const box = h("div", { "aria-live": "polite" }), area = h("div");
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "ms_y"), field("Evaluation", esel, "ms_e"))), box, area);
    async function loadYear() { const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]); esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name }))); classes = cr.ok ? cr.data.classes : []; await overview(); }
    ysel.addEventListener("change", loadYear); esel.addEventListener("change", overview);
    async function overview() {
      area.replaceChildren(); box.replaceChildren(); if (!esel.value) { area.append(msg("info", "No evaluations in this year.")); return; }
      const r = await ctx.call("missing.overview", { evaluationId: esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data, t = d.totals;
      const pctBar = p => h("div", { class: "bar", role: "img", "aria-label": (p || 0) + "% complete" }, h("div", { style: "width:" + (p || 0) + "%;height:8px;background:var(--accent,#2a6)" }));
      area.append(h("div", { class: "card" }, h("h2", { text: d.evaluation.name + " — completion" }),
        d.alert ? msg("err", "The marks deadline (" + d.deadline.date + ") has passed and marks are still incomplete.") : d.critical ? msg("info", "Some marks are still missing. Publication is blocked until they are entered.") : msg("ok", "All expected marks are entered."),
        h("p", {}, t.expectedStudents + " students expected; " + t.completeStudents + " complete, " + t.incompleteStudents + " incomplete. Overall completion " + (t.completionPct === null ? "n/a" : t.completionPct + "%") + "."),
        pctBar(t.completionPct), h("p", { class: "muted", text: "Missing subject records: " + t.missingSubjectRecords + ". Missing theory components: " + t.missingTheory + ". Missing practical components: " + t.missingPractical + ". Subjects awaiting submission: " + t.subjectsAwaitingSubmission + "." }), h("p", { class: "muted", text: d.note })),
        h("div", { class: "card" }, table(["Class", "Students", "Complete", "Incomplete", "Completion", "No record", "Missing theory", "Missing practical", "Awaiting submission", ""], d.classes.filter(c => c.expectedStudents).map(c => h("tr", { class: c.incompleteStudents ? "tie" : "" },
          h("td", { text: c.name }), h("td", { text: c.expectedStudents }), h("td", { text: c.completeStudents }), h("td", { text: c.incompleteStudents }), h("td", { text: c.completionPct === null ? "—" : c.completionPct + "%" }), h("td", { text: c.missingSubjectRecords }), h("td", { text: c.missingTheory }), h("td", { text: c.missingPractical }), h("td", { text: c.subjectsAwaitingSubmission }),
          h("td", {}, h("button", { class: "secondary small", text: "Open details", onclick: () => detail(c.classId) })))))));
    }
    async function detail(classId) {
      const params = () => ({ evaluationId: esel.value, classId: classId, sectionId: ssel.value || undefined, subjectId: sub.value || undefined, submissionStatus: st.value || undefined });
      const r = await ctx.call("missing.detail", params()); if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; } const d = r.data; box.replaceChildren();
      const cl = classes.find(c => c.id === classId); const keepS = ssel.value, keepU = sub.value;
      ssel.replaceChildren(h("option", { value: "", text: "All sections" }), ...((cl && cl.sections) || []).map(s => h("option", { value: s.id, text: "Section " + s.name }))); ssel.value = keepS;
      sub.replaceChildren(h("option", { value: "", text: "All subjects" }), ...((cl && cl.subjects) || []).map(s => h("option", { value: s.subjectId, text: s.name }))); sub.value = keepU;
      [ssel, sub, st].forEach(x => { x.onchange = () => detail(classId); });
      const dl = (label, action, type) => h("button", { class: "secondary", text: label, onclick: async ev => { ev.target.disabled = true; const x = await ctx.call(action, params()); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName, type); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + "."), ...(x.data.warnings || []).map(w => msg("info", w))); } else box.replaceChildren(msg("err", x.error.message)); } });
      const rows = d.subjects.map(s => { const note = h("input", { value: s.note || "", "aria-label": "Follow-up note for " + s.name, maxlength: 300, placeholder: "Follow-up note" });
        return h("tr", {}, h("td", { text: s.name }), h("td", { text: s.complete + " / " + s.expected }), h("td", { text: s.missingTheory + " / " + s.missingPractical }), h("td", {}, h("span", { class: "pill " + (s.submission === "SUBMITTED" ? "ok" : ""), text: s.submission === "SUBMITTED" ? "Submitted" : "Not submitted" })),
          h("td", {}, h("label", {}, h("input", { type: "checkbox", checked: s.reviewed, "aria-label": "Reviewed " + s.name, onchange: async ev => { const x = await ctx.call("missing.review", { evaluationId: esel.value, classId: classId, subjectId: s.subjectId, reviewed: ev.target.checked }); box.replaceChildren(x.ok ? msg("ok", "Review flag saved.") : msg("err", x.error.message)); } }), " Reviewed")),
          h("td", {}, note, h("button", { class: "secondary small", text: "Save note", onclick: async () => { const x = await ctx.call("missing.review", { evaluationId: esel.value, classId: classId, subjectId: s.subjectId, note: note.value }); box.replaceChildren(x.ok ? msg("ok", "Note saved.") : msg("err", x.error.message)); } })));
      });
      area.replaceChildren(h("div", { class: "card" }, h("h2", { text: "Class " + d.class.name + " — " + d.evaluation.name }), h("div", { class: "actions" }, h("button", { class: "secondary", text: "← All classes", onclick: () => { box.replaceChildren(); overview(); } }), field("Section", ssel, "ms_s"), field("Subject", sub, "ms_sub"), field("Submission", st, "ms_st"),
        dl("Export Excel", "missing.export", XLSX), dl("Print pending-marks register", "missing.pdf", "application/pdf")),
        h("p", { class: "muted", text: "Fix missing marks in Marks Entry; this view refreshes whenever you open it. Blank is never treated as zero." }), table(["Subject", "Complete", "Missing theory / practical", "Submission", "Review", "Follow-up note"], rows)),
        h("div", { class: "card" }, h("h3", { text: d.totalRecords + " affected record(s)" + (d.truncated ? " (first " + d.records.length + " shown; export for all)" : "") }),
          d.records.length ? table(["Roll", "Sec", "Name", "Student ID", "Subject", "Missing", "Record"], d.records.map(x => h("tr", {}, h("td", { text: x.rollNo }), h("td", { text: x.sectionName }), h("td", { text: x.fullName }), h("td", { text: x.studentId }), h("td", { text: x.subject }), h("td", { text: x.missing.join(" + ") }), h("td", { text: x.noRecord ? "No record" : "Partly entered" })))) : msg("ok", "Nothing is missing for this selection.")));
    }
    loadYear();
  }

  async function health(ctx) {
    const P = await pickers(ctx); if (!P) return; const { ysel, esel } = P; const box = h("div", { "aria-live": "polite" }), area = h("div");
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "hc_y"), field("Evaluation", esel, "hc_e"), h("button", { id: "hc_run", text: "Run health check", onclick: run }), h("button", { class: "secondary", text: "Export Excel", onclick: exp })),
      h("p", { class: "muted", text: "Read-only: the check never changes marks or results. Critical problems block publication; warnings need a decision; information is for awareness." })), box, area);
    async function loadYear() { const er = await ctx.call("evaluations.list", { academicYearId: ysel.value }); esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name }))); area.replaceChildren(); }
    ysel.addEventListener("change", loadYear);
    async function exp(ev) { ev.target.disabled = true; const x = await ctx.call("health.export", { evaluationId: esel.value }); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName, XLSX); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + ". Keep it private.")); } else box.replaceChildren(msg("err", x.error.message)); }
    async function run() {
      area.replaceChildren(); box.replaceChildren(); if (!esel.value) { box.append(msg("info", "Choose an evaluation.")); return; }
      const r = await ctx.call("health.run", { evaluationId: esel.value }); if (!r.ok) { box.append(msg("err", r.error.message)); return; } const d = r.data, label = { BLOCKED: "Blocked — critical problems found", REVIEW: "Needs review — warnings only", READY: "Ready — no problems found" };
      area.append(h("div", { class: "card", id: "hc_result" }, h("h2", { text: d.evaluation.name + ": " + label[d.verdict] }), msg(d.verdict === "BLOCKED" ? "err" : d.verdict === "REVIEW" ? "info" : "ok", d.counts.CRITICAL + " critical, " + d.counts.WARNING + " warning, " + d.counts.INFO + " information. " + d.studentsChecked + " students checked; " + d.affectedStudents + " with critical problems."),
        h("p", { class: "muted", text: d.exceptionPolicy })), ...["CRITICAL", "WARNING", "INFO"].map(sev => { const list = d.issues.filter(i => i.severity === sev); return list.length ? h("div", { class: "card" }, h("h3", { text: { CRITICAL: "Critical", WARNING: "Warnings", INFO: "Information" }[sev] + " (" + list.length + ")" }),
        table(["Class", "Problem", "Count", "Examples"], list.map(i => h("tr", { class: sev === "CRITICAL" ? "tie" : "" }, h("td", { text: i.className || "All" }), h("td", { text: i.message }), h("td", { text: i.count }), h("td", { text: i.samples.join("; ") }))))) : null; }));
    }
    loadYear();
  }
  window.PAGES.missing = missing; window.PAGES.health = health;
})();
