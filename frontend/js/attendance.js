// Attendance (stage 15). Unmarked is never absent; saved records change only with a reason (kept in correction history).
(function () {
  const { h, msg, field, select } = window.UI;
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  async function attendance(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    const years = yr.data.years; if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return; }
    const today = new Date().toISOString().slice(0, 10);
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), csel = select([], ""), ssel = select([["", "All sections"]], "");
    const date = h("input", { type: "date", id: "at_d", value: today, max: today, "aria-label": "Date" }), month = h("input", { type: "month", id: "at_m", value: today.slice(0, 7), "aria-label": "Month" });
    const from = h("input", { type: "date", id: "at_f", "aria-label": "From" }), to = h("input", { type: "date", id: "at_t", "aria-label": "To" });
    const box = h("div", { "aria-live": "polite" }), area = h("div"), bar = h("div", { class: "tabs", role: "tablist" }); let tab = "day", classes = [];
    const tabs = [["day", "Daily attendance"], ["register", "Monthly register"], ["summary", "Summary & review"]];
    tabs.forEach(([k, l]) => bar.append(h("button", { role: "tab", text: l, "aria-selected": String(k === tab), onclick: () => { tab = k; [...bar.children].forEach((b, i) => b.setAttribute("aria-selected", String(tabs[i][0] === k))); load(); } })));
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "at_y"), field("Class", csel, "at_c"), field("Section", ssel, "at_s"))), bar, box, area);
    const fillSec = () => { const c = classes.find(x => x.id === csel.value); ssel.replaceChildren(h("option", { value: "", text: "All sections" }), ...((c && c.sections) || []).map(s => h("option", { value: s.id, text: "Section " + s.name }))); };
    async function loadYear() { const cr = await ctx.call("classes.list", { academicYearId: ysel.value }); classes = cr.ok ? cr.data.classes : []; csel.replaceChildren(...classes.map(c => h("option", { value: c.id, text: "Class " + c.name }))); fillSec(); await load(); }
    ysel.addEventListener("change", loadYear); csel.addEventListener("change", () => { fillSec(); load(); }); ssel.addEventListener("change", () => load());
    const save64 = (b64, name, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
    const base = () => ({ classId: csel.value, sectionId: ssel.value || undefined });
    const dl = (label, action, params, type, keep) => h("button", { class: "secondary", text: label, onclick: async ev => { ev.target.disabled = true; const x = await ctx.call(action, params()); ev.target.disabled = false;
      if (x.ok) { save64(x.data.base64, x.data.fileName, type); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + "." + (keep ? " Keep it private." : "")), ...(x.data.warnings || []).map(w => msg("info", w))); } else box.replaceChildren(msg("err", x.error.message)); } });
    const table = (heads, rows) => h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { text: x })))), h("tbody", {}, rows)));
    async function load(note) {
      area.replaceChildren(); box.replaceChildren(); if (!csel.value) { area.append(msg("info", "This year has no classes yet.")); return; }
      if (tab === "register") return register(); if (tab === "summary") return summary(); return daily(note);
    }
    const stateText = { NOT_RECORDED: "Not recorded yet", PARTIAL: "Partly recorded", COMPLETE: "Complete", NO_STUDENTS: "No active students" };
    async function daily(note) {
      const r = await ctx.call("attendance.day", Object.assign(base(), { date: date.value })); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data, cells = {};
      const sels = d.rows.map(x => { const s = h("select", { "aria-label": "Status for " + x.fullName, "data-id": x.studentId }, h("option", { value: "", text: "— not marked" }), ...d.statuses.map(t => h("option", { value: t.code, text: t.code + " — " + t.label })));
        s.value = x.status; s.disabled = d.locked; cells[x.studentId] = s; return s; });
      const reason = h("input", { id: "at_reason", placeholder: "Reason for changing saved records", "aria-label": "Reason for correction" }), rest = select(d.statuses.map(t => [t.code, t.code + " — " + t.label]), d.statuses[0].code);
      const changed = () => d.rows.filter(x => x.status !== "" && cells[x.studentId].value !== "" && cells[x.studentId].value !== x.status).length;
      async function save(extra) {
        const entries = d.rows.filter(x => cells[x.studentId].value !== x.status || (extra && false)).map(x => ({ studentId: x.studentId, status: cells[x.studentId].value, version: x.version || undefined })).filter(e => e.status !== "");
        const x = await ctx.call("attendance.save", Object.assign(base(), { date: date.value, entries: entries, reason: reason.value || undefined }, extra || {}));
        if (x.ok) load("Saved: " + x.data.created + " new, " + x.data.corrected + " corrected."); else box.replaceChildren(msg("err", x.error.message), ...((x.error.details || []).slice(0, 5).map(e => msg("err", e.message))));
      }
      area.append(h("div", { class: "card" }, h("h2", { text: "Class " + d.class.name + " — " + d.date }), h("p", {}, stateText[d.dayState] + ": " + d.marked + " of " + d.total + " marked" + (d.unmarked ? ", " + d.unmarked + " not marked (not counted as absent)" : "") + "."),
        d.locked ? msg("info", "This academic year is archived. Attendance is read-only.") : null,
        h("div", { class: "actions" }, field("Date", date, "at_d2")), h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, ["Roll", "Name", "Student ID", "Sec", "Status"].map(x => h("th", { text: x })))),
          h("tbody", {}, d.rows.map(x => h("tr", {}, h("td", { text: x.rollNo }), h("td", { text: x.fullName }), h("td", { text: x.studentId }), h("td", { text: x.sectionName }), h("td", {}, cells[x.studentId])))))),
        d.locked ? null : h("div", { class: "actions" }, field("Reason (needed only when changing a saved status)", reason, "at_r2"), h("button", { id: "at_save", text: "Save attendance", onclick: () => save() })),
        d.locked || !d.unmarked ? null : h("div", { class: "actions" }, field("Mark all NOT-yet-marked students as", rest, "at_rest"), h("button", { id: "at_rest_btn", class: "secondary", text: "Mark the rest…", onclick: () => { if (confirm("Mark all " + d.unmarked + " unmarked student(s) as " + rest.value + "? Saved records are not changed.")) save({ remainingStatus: rest.value, confirmRemaining: true }); } }))));
      date.addEventListener("change", () => load());
      if (note) box.replaceChildren(msg("ok", note));
    }
    async function register() {
      const r = await ctx.call("attendance.register", Object.assign(base(), { month: month.value })); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data, dayHeads = []; for (let i = 1; i <= d.days; i++) dayHeads.push(String(i));
      area.append(h("div", { class: "card" }, h("h2", { text: "Register — Class " + d.class.name + ", " + d.month }), h("p", { class: "muted", text: "A blank box means attendance was not recorded that day (it is not an absence). " + d.statuses.map(s => s.code + " = " + s.label).join(", ") + "." }),
        h("div", { class: "actions" }, field("Month", month, "at_m2"), dl("Download Excel", "attendance.export", () => Object.assign(base(), { kind: "register", month: month.value }), XLSX, true), dl("Blank register PDF (to print)", "attendance.registerPdf", () => Object.assign(base(), { month: month.value }), "application/pdf")),
        table(["Roll", "Name"].concat(dayHeads, ["P", "A"]), d.rows.map(x => h("tr", {}, h("td", { text: x.rollNo }), h("td", { text: x.fullName }), ...dayHeads.map(k => h("td", { text: x.cells[k] || "" })), h("td", { text: x.present }), h("td", { text: x.absent }))))));
      month.addEventListener("change", () => load());
    }
    async function summary() {
      const r = await ctx.call("attendance.summary", Object.assign(base(), { from: from.value || undefined, to: to.value || undefined })); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data, pr = () => Object.assign(base(), { from: from.value || undefined, to: to.value || undefined });
      area.append(h("div", { class: "card" }, h("h2", { text: "Attendance summary — Class " + d.class.name }), h("p", {}, d.from + " to " + d.to + ". Days attendance was recorded: " + d.instructionalDays + ". Class average: " + (d.classAverage === null ? "not enough data" : d.classAverage + "%") + "."), h("p", { class: "muted", text: d.explanation }),
        d.belowThreshold ? msg("info", d.belowThreshold + " student(s) are below " + d.warnThresholdPct + "% — listed for staff review only.") : null,
        h("div", { class: "actions" }, field("From", from, "at_f2"), field("To", to, "at_t2"), h("button", { class: "secondary", text: "Apply", onclick: () => load() }), dl("Download Excel", "attendance.export", pr, XLSX, true), dl("Download PDF", "attendance.summaryPdf", pr, "application/pdf")),
        table(["Roll", "Name", "Sec", "Counted days", "Present", "Absent", "Excluded", "%", "For staff review"], d.rows.map(x => h("tr", { class: x.belowThreshold ? "tie" : "" }, h("td", { text: x.rollNo }), h("td", { text: x.fullName }), h("td", { text: x.sectionName }), h("td", { text: x.counted }), h("td", { text: x.present }), h("td", { text: x.absent }), h("td", { text: x.excluded }),
          h("td", { text: x.percentage === null ? "—" : x.percentage + "%" }), h("td", { text: x.belowThreshold ? "Below " + d.warnThresholdPct + "%" : x.enoughData ? "" : "Not enough recorded days" }))))));
    }
    loadYear();
  }
  window.PAGES.attendance = attendance;
})();
