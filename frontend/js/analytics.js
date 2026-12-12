// Analytics (stage 17). Read-only, descriptive, neutral wording. Every chart has a table beside it.
(function () {
  const { h, msg, field, select } = window.UI;
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", NS = "http://www.w3.org/2000/svg";
  const save64 = (b64, name, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
  const table = (heads, rows) => h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { text: x })))), h("tbody", {}, rows)));
  const td = v => h("td", { text: v === null || v === undefined ? "—" : String(v) });
  const el = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v)); kids.forEach(k => k && e.append(k)); return e; };
  const txt = (x, y, s, o) => { const t = el("text", Object.assign({ x, y, "font-size": 11, fill: "currentColor" }, o || {})); t.textContent = s; return t; };
  function bars(title, items) {            // items: [{label, value, note}] value = percent 0..100
    const W = 520, rowH = 24, H = items.length * rowH + 8, svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": title, style: "max-width:100%;height:auto" });
    items.forEach((it, i) => { const y = i * rowH + 4, w = Math.max(0, Math.min(100, it.value || 0)) * 3.2; svg.append(txt(0, y + 15, it.label, { "font-size": 12 }), el("rect", { x: 70, y: y + 2, width: 320, height: 16, fill: "currentColor", opacity: ".08", rx: 3 }), el("rect", { x: 70, y: y + 2, width: w, height: 16, fill: "#2a6fb0", rx: 3 }), txt(396, y + 15, it.note, { "font-size": 12 })); });
    return svg;
  }
  function scatter(points, thr) {
    const W = 420, H = 300, L = 44, B = 36, sx = v => L + v / 100 * (W - L - 10), sy = v => H - B - v / 100 * (H - B - 10), svg = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Attendance percentage against marks percentage, one point per student", style: "max-width:100%;height:auto" });
    [0, 25, 50, 75, 100].forEach(v => { svg.append(el("line", { x1: L, x2: W - 10, y1: sy(v), y2: sy(v), stroke: "currentColor", opacity: ".12" }), txt(4, sy(v) + 4, v + "%"), txt(sx(v) - 10, H - B + 16, v + "%")); });
    if (thr) svg.append(el("line", { x1: sx(thr), x2: sx(thr), y1: 10, y2: H - B, stroke: "#b8741a", "stroke-dasharray": "4 3" }));
    points.forEach(p => { const c = el("circle", { cx: sx(p.x), cy: sy(p.y), r: 5, fill: "#2a6fb0", opacity: ".8" }); const t = el("title"); t.textContent = p.name + ": attendance " + p.x + "%, marks " + p.y + "%"; c.append(t); svg.append(c); });
    svg.append(txt(L, H - 4, "Attendance % (horizontal) vs marks % (vertical)"));
    return svg;
  }
  async function analytics(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; } const years = yr.data.years; if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), esel = select([], ""), csel = select([], ""), ssel = select([["", "All sections"]], "");
    const box = h("div", { "aria-live": "polite" }), area = h("div"), bar = h("div", { class: "tabs", role: "tablist" }); let tab = "grades", classes = [], attFrom = "", attTo = "", thrVal = "";
    const tabs = [["grades", "Grade distribution"], ["overview", "Class overview"], ["compare", "Comparisons"], ["trend", "Trends & history"], ["att", "Attendance vs performance"], ["whatif", "What-if"]];
    tabs.forEach(([k, l]) => bar.append(h("button", { role: "tab", text: l, "data-tab": k, "aria-selected": String(k === tab), onclick: () => { tab = k; [...bar.children].forEach((b, i) => b.setAttribute("aria-selected", String(tabs[i][0] === k))); load(); } })));
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "an_y"), field("Evaluation", esel, "an_e"), field("Class", csel, "an_c"), field("Section", ssel, "an_s"))), bar, box, area);
    const fillSec = () => { const c = classes.find(x => x.id === csel.value); ssel.replaceChildren(h("option", { value: "", text: "All sections" }), ...((c && c.sections) || []).map(s => h("option", { value: s.id, text: "Section " + s.name }))); };
    async function loadYear() { const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]); esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name }))); classes = cr.ok ? cr.data.classes : []; csel.replaceChildren(...classes.map(c => h("option", { value: c.id, text: "Class " + c.name }))); fillSec(); await load(); }
    ysel.addEventListener("change", loadYear); csel.addEventListener("change", () => { fillSec(); load(); }); [esel, ssel].forEach(x => x.addEventListener("change", () => load()));
    const base = () => ({ evaluationId: esel.value, classId: csel.value, sectionId: ssel.value || undefined });
    const dl = (label, extra) => h("button", { class: "secondary", text: label, onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("analytics.export", Object.assign(base(), extra())); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName, XLSX); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + ". Keep it private.")); } else box.replaceChildren(msg("err", x.error.message)); } });
    const gradeBlock = (title, g) => h("div", { class: "card" }, h("h3", { text: title }), h("p", { class: "muted", text: g.included + " student(s) included" + (g.excludedIncomplete !== undefined ? ", " + g.excludedIncomplete + " excluded (incomplete marks)" : ", " + g.excludedMissing + " excluded (this subject's marks missing)") + "." }),
      g.included ? bars(title + " grade chart", g.grades.map(x => ({ label: x.grade, value: x.percent, note: x.count + " (" + (x.percent === null ? 0 : x.percent) + "%)" }))) : null, table(["Grade", "Range", "Students", "% of included"], g.grades.map(x => h("tr", {}, td(x.grade), td(x.min + "–" + x.max), td(x.count), td(x.percent === null ? "—" : x.percent + "%")))));
    async function load() {
      area.replaceChildren(); box.replaceChildren(); if (!csel.value || !esel.value) { area.append(msg("info", "This year needs classes and evaluations first.")); return; }
      ({ grades, overview, compare, trend, att, whatif })[tab]();
    }
    async function grades() {
      const r = await ctx.call("analytics.gradeDistribution", base()); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      area.append(h("div", { class: "card" }, h("h2", { text: "Grade distribution — Class " + d.class.name + ", " + d.evaluation.name }), h("p", {}, d.population), h("p", { class: "muted", text: d.denominator }), h("div", { class: "actions" }, dl("Export Excel", () => ({ report: "grade" }))),
        h("p", {}, "Result status: " + d.statuses.map(s => s.status + " " + s.count).join(", ") + (d.passRuleSet ? "" : " (no pass rule is set, so complete results show as COMPLETE)") + ".")), gradeBlock("All included students", d.overall),
        ...(d.sections.length > 1 ? d.sections.map(s => gradeBlock("Section " + s.sectionName, s)) : []), h("div", { class: "card" }, h("h3", { text: "Subject-wise" }), h("p", { class: "muted", text: "Each subject uses only students whose marks for that subject are complete." })), ...d.subjects.map(s => gradeBlock(s.name, s)));
      const y = await ctx.call("analytics.yearComparison", base());
      if (y.ok && y.data.years.length > 1) area.append(h("div", { class: "card" }, h("h3", { text: "Academic-year comparison — Class " + y.data.className + ", " + y.data.evaluationName }), h("p", { class: "muted", text: y.data.note }), table(["Year", "Students", "Included", "Average %"].concat(y.data.years[0].grades.map(g => g.grade)), y.data.years.map(x => h("tr", {}, td(x.academicYear.label), td(x.students), td(x.included), td(x.averagePercentage), ...x.grades.map(g => td(g.count)))))));
    }
    async function overview() {
      const thr = h("input", { type: "number", min: 1, max: 100, "aria-label": "Support threshold percent", style: "width:6em" }); const r = await ctx.call("analytics.overview", Object.assign(base(), { supportBelowPct: thrVal || undefined })); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data; thr.value = d.supportThreshold;
      area.append(h("div", { class: "card" }, h("h2", { text: "Class overview — Class " + d.class.name + ", " + d.evaluation.name }), h("p", {}, d.population),
        h("p", {}, "Students with complete marks: " + d.stats.eligible + " of " + d.stats.students + ". Class average: " + (d.stats.averagePercentage === null ? "n/a" : d.stats.averagePercentage + "%") + ". Highest total: " + (d.highestTotal === null ? "n/a" : d.highestTotal) + ". Lowest total: " + (d.lowestTotal === null ? "n/a" : d.lowestTotal) + "."),
        h("p", {}, "Class topper(s): " + (d.classToppers.map(x => x.fullName + " (" + x.percentage + "%)").join(", ") || "none yet"))),
        h("div", { class: "card" }, h("h3", { text: "Subjects" }), bars("Subject average percentage", d.subjects.filter(s => s.averagePercentage !== null).map(s => ({ label: s.name.slice(0, 10), value: s.averagePercentage, note: s.averagePercentage + "%" }))),
          table(["Subject", "Entered", "Missing", "Average marks", "Average %", "Highest", "Lowest", "Subject topper(s)"], d.subjects.map(s => h("tr", {}, td(s.name), td(s.entered), td(s.missing), td(s.averageMarks), td(s.averagePercentage), td(s.highest), td(s.lowest), td(s.toppers.map(x => x.fullName).join(", ") || "—"))))),
        h("div", { class: "card" }, h("h3", { text: "Students who may benefit from additional support" }), h("div", { class: "actions" }, field("Overall or any subject below (%)", thr, "an_thr2"), h("button", { class: "secondary", text: "Apply", onclick: () => { thrVal = thr.value; load(); } })), h("p", { class: "muted", text: d.supportNote }),
          d.supportList.length ? table(["Roll", "Name", "Sec", "Overall %", "Subjects below threshold"], d.supportList.map(s => h("tr", {}, td(s.rollNo), td(s.fullName), td(s.sectionName), td(s.percentage + "%"), td(s.subjectsBelow.join("; ") || "—")))) : msg("ok", "No student is below the threshold.")));
    }
    async function compare() {
      const [c, e] = await Promise.all([ctx.call("analytics.classComparison", { evaluationId: esel.value }), ctx.call("analytics.evaluationComparison", base())]);
      const row = (x, k) => h("tr", {}, td(x.name), td(x.students), td(x.eligible), td(x.incomplete), td(x.averagePercentage), td(x.highestPercentage), td(x.lowestPercentage));
      if (c.ok) area.append(h("div", { class: "card" }, h("h3", { text: "Class comparison — " + c.data.evaluation.name }), h("p", { class: "muted", text: c.data.note }), bars("Class average percentage", c.data.classes.filter(x => x.averagePercentage !== null).map(x => ({ label: "Class " + x.name, value: x.averagePercentage, note: x.averagePercentage + "%" }))), table(["Class", "Students", "Complete", "Incomplete", "Average %", "Highest %", "Lowest %"], c.data.classes.map(row)))); else area.append(msg("err", c.error.message));
      if (e.ok) area.append(h("div", { class: "card" }, h("h3", { text: "Evaluation comparison — Class " + e.data.class.name }), h("p", { class: "muted", text: e.data.note }), bars("Average percentage by evaluation", e.data.evaluations.filter(x => x.averagePercentage !== null).map(x => ({ label: "Eval " + x.sequence, value: x.averagePercentage, note: x.averagePercentage + "%" }))), table(["Evaluation", "Students", "Complete", "Incomplete", "Average %", "Highest %", "Lowest %"], e.data.evaluations.map(row))));
    }
    async function trend() {
      const r = await ctx.call("analytics.trend", base()); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      area.append(h("div", { class: "card" }, h("h2", { text: "Performance trend — Class " + d.class.name }), h("p", { class: "muted", text: d.note }),
        h("h3", { text: "Most improved" }), d.mostImproved.length ? table(["Name", "Sec", "Change (points)"].concat(d.evaluations.map(e => e.sequence + (["st", "nd", "rd"][e.sequence - 1] || "th"))), d.mostImproved.map(x => h("tr", {}, td(x.fullName), td(x.sectionName), td("+" + x.change), ...x.percentages.map(v => td(v === null ? null : v + "%"))))) : msg("info", "Not enough complete evaluations yet.")),
        h("div", { class: "card" }, h("h3", { text: "All students" }), table(["Roll", "Name", "Sec"].concat(d.evaluations.map(e => "Eval " + e.sequence + " %"), ["Change", "Direction"]), d.rows.map(x => h("tr", {}, td(x.rollNo), h("td", {}, h("button", { class: "link", text: x.fullName, onclick: () => history(x.studentId) })), td(x.sectionName), ...x.percentages.map(v => td(v === null ? null : v + "%")), td(x.change), td(x.direction))))));
    }
    async function history(studentId) {
      const r = await ctx.call("analytics.studentHistory", { studentId: studentId, academicYearId: ysel.value }); if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; } const d = r.data;
      const dlg = h("dialog", {}, h("h2", { text: d.student.fullName + " — performance history" }), ...d.evaluations.map(e => h("div", {}, h("h3", { text: e.name + ": " + (e.percentage === null ? "incomplete (" + e.missing.length + " subject(s) missing)" : e.total + "/" + e.fullMarks + " — " + e.percentage + "% — " + e.grade) }), table(["Subject", "Marks", "Full", "%", "Grade"], e.subjects.map(s => h("tr", {}, td(s.name), td(s.obtained), td(s.full), td(s.percentage), td(s.grade)))))), h("div", { class: "actions" }, h("button", { class: "secondary", text: "Close", onclick: () => { dlg.close(); dlg.remove(); } })));
      document.body.append(dlg); dlg.showModal();
    }
    async function att() {
      const from = h("input", { type: "date", id: "an_f", "aria-label": "From" }), to = h("input", { type: "date", id: "an_t", "aria-label": "To" });
      const r = await ctx.call("analytics.attendancePerformance", Object.assign(base(), { from: attFrom || undefined, to: attTo || undefined })); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data; from.value = d.attendanceRange.from; to.value = d.attendanceRange.to;
      area.append(h("div", { class: "card" }, h("h2", { text: "Attendance vs academic performance — Class " + d.class.name + ", " + d.evaluation.name }),
        h("p", {}, "Attendance period: " + d.attendanceRange.from + " to " + d.attendanceRange.to + " (" + d.instructionalDays + " days recorded). Marks: " + d.evaluation.name + (d.evaluation.examDate ? " (exam date " + d.evaluation.examDate + ")" : "") + "."),
        h("p", {}, "Students compared: " + d.sampleSize + " of " + d.totalStudents + ". Left out: " + d.exclusions.marksIncomplete + " with incomplete marks, " + d.exclusions.attendanceInsufficient + " with fewer than " + d.minRecordedDays + " counted attendance days."),
        h("p", { class: "muted", text: d.explanation }), msg("info", d.caution),
        h("div", { class: "actions" }, field("From", from, "an_f2"), field("To", to, "an_t2"), h("button", { class: "secondary", text: "Apply", onclick: () => { attFrom = from.value; attTo = to.value; load(); } }), dl("Export Excel", () => ({ report: "attendance", from: attFrom || undefined, to: attTo || undefined })))),
        h("div", { class: "card" }, h("h3", { text: "Overview" }), d.correlation === null ? h("p", { text: "Not enough students to show a correlation figure (at least " + d.minSample + " are needed)." }) : h("p", {}, "Correlation coefficient: " + d.correlation + " (" + d.association + " association in this sample). This describes a pattern only; it does not show cause."),
          d.points.length ? scatter(d.points, d.warnThresholdPct) : null, table(["Attendance band", "Students", "Average marks %"], d.bands.map(b => h("tr", {}, td(b.label), td(b.students), td(b.averagePercentage))))),
        h("div", { class: "card" }, h("h3", { text: "Students" }), table(["Roll", "Name", "Sec", "Counted days", "Present", "Absent", "Attendance %", "Marks %", "Grade", "Rank", "Note"], d.rows.map(x => h("tr", { class: x.flags.length ? "tie" : "" }, td(x.rollNo), td(x.fullName), td(x.sectionName), td(x.countedDays), td(x.present), td(x.absent), td(x.attendancePercentage === null ? null : x.attendancePercentage + "%"), td(x.percentage === null ? null : x.percentage + "%"), td(x.grade), td(x.rank === null ? null : x.rank + (x.rankIsTie ? " (tie)" : "")), td(x.included ? x.flags.join("; ") : "Left out: " + x.exclusionReasons.join("; ")))))));
    }
    async function whatif() {
      const m = await ctx.call("marks.matrix", base()); if (!m.ok) { area.append(msg("err", m.error.message)); return; } const stu = select(m.data.students.map(s => [s.studentId, s.rollNo + " — " + s.fullName]), m.data.students[0] ? m.data.students[0].studentId : ""), inputs = {};
      const grid = h("div", {}); m.data.columns.forEach(c => { const t = c.componentType !== "PRACTICAL" ? h("input", { type: "number", step: "0.01", min: 0, max: c.fullTheory, "aria-label": c.name + " theory (out of " + c.fullTheory + ")", placeholder: "Theory /" + c.fullTheory, style: "width:8em" }) : null, p = c.componentType !== "THEORY" ? h("input", { type: "number", step: "0.01", min: 0, max: c.fullPractical, "aria-label": c.name + " practical (out of " + c.fullPractical + ")", placeholder: "Practical /" + c.fullPractical, style: "width:8em" }) : null; inputs[c.subjectId] = { t, p }; grid.append(h("div", { class: "actions" }, h("strong", { text: c.name }), t, p)); });
      const out = h("div", { "aria-live": "polite", id: "an_out" });
      area.append(h("div", { class: "card" }, h("h2", { text: "What-if calculator" }), msg("info", "HYPOTHETICAL: nothing you type here is saved, official or published. Leave a box empty to keep the saved mark."), field("Student", stu, "an_st"), grid,
        h("button", { id: "an_go", text: "Show hypothetical result", onclick: async () => {
          const changes = m.data.columns.map(c => ({ subjectId: c.subjectId, theory: inputs[c.subjectId].t ? inputs[c.subjectId].t.value : "", practical: inputs[c.subjectId].p ? inputs[c.subjectId].p.value : "" })).filter(c => c.theory !== "" || c.practical !== "");
          const r = await ctx.call("analytics.whatIf", Object.assign(base(), { studentId: stu.value, changes: changes })); if (!r.ok) { out.replaceChildren(msg("err", r.error.message)); return; } const d = r.data, fmt = x => x.status === "INCOMPLETE" ? "Incomplete (" + x.missing.length + " subject(s) missing)" : x.total + "/" + x.fullMarks + " — " + x.percentage + "% — grade " + x.grade + " — estimated rank " + x.estimatedRank + (x.tiedWithOthers ? " (tied with " + x.tiedWithOthers + ")" : "");
          out.replaceChildren(msg("info", d.label), table(["", "Result"], [h("tr", {}, td("Saved marks"), td(fmt(d.current))), h("tr", {}, td("Hypothetical"), td(fmt(d.hypotheticalResult)))]), h("p", { class: "muted", text: d.note }));
        } }), out));
    }
    loadYear();
  }
  window.PAGES.analytics = analytics;
})();
