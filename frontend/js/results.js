// Results & grading (stage 13): live draft results from saved marks. Missing marks are never counted as zero.
(function () {
  const { h, msg, field, select } = window.UI;
  async function results(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    const years = yr.data.years; if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), esel = select([], ""), csel = select([], ""), ssel = select([["", "All sections"]], "");
    const box = h("div", { "aria-live": "polite" }), area = h("div"); let classes = [];
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "rs_y"), field("Evaluation", esel, "rs_e"), field("Class", csel, "rs_c"), field("Section", ssel, "rs_s"))), box, area);
    async function loadYear() {
      const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]);
      esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name }))); classes = cr.ok ? cr.data.classes : [];
      csel.replaceChildren(...classes.map(c => h("option", { value: c.id, text: "Class " + c.name }))); fillSec(); await load();
    }
    const fillSec = () => { const c = classes.find(x => x.id === csel.value); ssel.replaceChildren(h("option", { value: "", text: "All sections" }), ...((c && c.sections) || []).map(s => h("option", { value: s.id, text: "Section " + s.name }))); };
    ysel.addEventListener("change", loadYear); csel.addEventListener("change", () => { fillSec(); load(); }); [esel, ssel].forEach(x => x.addEventListener("change", () => load()));
    const fmt = v => v == null ? "—" : v;
    async function load(note) {
      area.replaceChildren(); if (!esel.value || !csel.value) { area.append(msg("info", "This year has no classes yet.")); return; }
      const r = await ctx.call("results.list", { evaluationId: esel.value, classId: csel.value, sectionId: ssel.value || undefined }); if (!r.ok) { area.append(msg("err", r.error.message)); return; }
      const d = r.data; area._cols = d.columns; const c = d.counts, rules = d.rules, ruleText = rules.passMarkPercent == null && rules.subjectPassPercent == null ? "No pass mark rule set (Settings → Results)." : "Pass rule: overall ≥ " + (rules.passMarkPercent == null ? "—" : rules.passMarkPercent + "%") + ", each subject ≥ " + (rules.subjectPassPercent == null ? "—" : rules.subjectPassPercent + "%") + ".";
      const stale = c.total - c.upToDate;
      const head = [h("th", { text: "Roll" }), h("th", { text: "Student ID" }), h("th", { text: "Name" }), h("th", { text: "Sec" })].concat(d.columns.map(col => h("th", { text: col.name + " /" + col.full })), ["Total", "Full", "%", "Grade", "Status", ""].map(x => h("th", { text: x })));
      const body = h("tbody", {}, d.rows.map(row => h("tr", { class: row.status === "INCOMPLETE" ? "incomplete" : "" }, h("td", { text: row.rollNo }), h("td", { text: row.studentId }), h("td", { text: row.fullName }), h("td", { text: row.sectionName }),
        d.columns.map(col => { const s = row.subjects.find(x => x.subjectId === col.subjectId); return h("td", { text: s.obtained == null ? "missing" : s.obtained + (s.grade ? " (" + s.grade + ")" : ""), class: s.obtained == null ? "muted" : "" }); }),
        h("td", { text: fmt(row.total) }), h("td", { text: fmt(row.fullMarks) }), h("td", { text: row.percentage == null ? "—" : row.percentage + "%" }), h("td", { text: fmt(row.grade) }), h("td", {}, h("span", { class: "pill " + (row.status === "FAIL" ? "" : row.status === "INCOMPLETE" ? "" : "ok"), text: row.status })),
        h("td", {}, h("button", { class: "secondary small", text: "Details", onclick: () => detail(row) })))));
      area.append(h("div", { class: "card" }, h("h2", { text: d.evaluation.name + " — Class " + d.class.name }),
        h("p", {}, c.total + " student(s): " + c.complete + " complete, " + c.pass + " pass, " + c.fail + " fail, " + c.incomplete + " incomplete" + (d.averagePercentage != null ? " · average " + d.averagePercentage + "%" : "") + "."), h("p", { class: "muted", text: ruleText + " Grades use the bands in Settings → Grades. Incomplete students have no total, percentage or grade until every required mark is entered." }),
        msg(stale ? "info" : "ok", stale ? stale + " of " + c.total + " student(s) have no saved draft result or it is out of date. Draft results are not visible to the public." : "Draft results saved and up to date."),
        h("div", { class: "actions" }, h("button", { text: "Calculate and save draft results", onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("results.calculate", { evaluationId: esel.value, classId: csel.value }); ev.target.disabled = false; if (x.ok) load("Draft results saved for " + x.data.calculated + " student(s). Nothing is published."); else box.replaceChildren(msg("err", x.error.message)); } }))),
        h("div", { class: "card" }, h("div", { style: "overflow:auto;max-height:70vh" }, h("table", { class: "matrix" }, h("thead", {}, h("tr", {}, head)), body))));
      if (note) box.replaceChildren(msg("ok", note));
    }
    function detail(row) {
      const dlg = h("dialog", {}, h("h2", { text: row.fullName + " (roll " + row.rollNo + ")" }),
        h("table", {}, h("thead", {}, h("tr", {}, ["Subject", "Theory", "Practical", "Obtained", "Full", "%", "Grade"].map(x => h("th", { text: x })))), h("tbody", {}, row.subjects.map(s => { const col = columnsOf(row, s); return h("tr", {}, h("td", { text: col }), h("td", { text: fmt(s.theory) }), h("td", { text: fmt(s.practical) }), h("td", { text: s.obtained == null ? "missing" : s.obtained }), h("td", { text: s.full }), h("td", { text: s.percentage == null ? "—" : s.percentage + "%" }), h("td", { text: fmt(s.grade) })); }))),
        h("p", {}, row.status === "INCOMPLETE" ? "Incomplete — missing: " + row.missing.map(m => m.subject + " (" + m.components.join(", ") + ")").join("; ") + "." : "Total " + row.total + " / " + row.fullMarks + " = " + row.percentage + "% — grade " + row.grade + " — " + row.status + (row.failReasons.length ? " (" + row.failReasons.join("; ") + ")" : "")),
        h("div", { class: "actions" }, h("button", { text: "Close", onclick: () => { dlg.close(); dlg.remove(); } }))); document.body.append(dlg); dlg.showModal();
    }
    const columnsOf = (row, s) => { const c = (area._cols || []).find(x => x.subjectId === s.subjectId); return c ? c.name : s.subjectId; };
    loadYear();
  }
  window.PAGES.results = results;
})();
