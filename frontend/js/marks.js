// Digital marks entry (stage 10): spreadsheet-style class matrix. The browser only pre-checks; the server re-validates every cell.
(function () {
  const { h, msg, field, select } = window.UI;
  let dirtyFlag = false;
  window.addEventListener("beforeunload", ev => { if (dirtyFlag) { ev.preventDefault(); ev.returnValue = ""; } });
  const num = v => (v === "" || v == null ? "" : String(v));

  async function marks(ctx) {
    dirtyFlag = false;
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    const years = yr.data.years;
    if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id);
    const esel = select([], ""), csel = select([], ""), ssel = select([["", "All sections"]], "");
    const box = h("div", { "aria-live": "polite" }), area = h("div");
    const guard = () => !dirtyFlag || confirm("You have unsaved marks. Leave without saving?");
    const pdfBtn = h("button", { class: "secondary", text: "Download Physical Marks Entry PDF", onclick: async ev => {
      if (!csel.value) { box.replaceChildren(msg("err", "Choose a class first.")); return; }
      ev.target.disabled = true; const r = await ctx.call("marks.physicalPdf", { academicYearId: ysel.value, classId: csel.value }); ev.target.disabled = false;
      if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; }
      const bin = atob(r.data.base64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      const u = URL.createObjectURL(new Blob([a], { type: "application/pdf" })), l = h("a", { href: u, download: r.data.fileName }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000);
      box.replaceChildren(msg("ok", "Downloaded " + r.data.fileName + " (" + r.data.students + " students, " + r.data.pages + " page(s)). Keep it private."), ...(r.data.warnings || []).map(w => msg("info", w)));
    } });
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "mk_y"), field("Evaluation", esel, "mk_e"), field("Class", csel, "mk_c"), field("Section", ssel, "mk_s")),
      h("div", { class: "actions" }, pdfBtn, h("span", { class: "muted", text: "Printable A4 register for handwritten marks — uses the class selected above." }))), box, area);
    // ---- Excel import / export (stage 12) ----
    const XLSX_T = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileIn = h("input", { type: "file", accept: ".xlsx", "aria-label": "Marks workbook" }), prevBox = h("div");
    const saveB64 = (b64, name) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type: XLSX_T })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
    const sel = () => ({ evaluationId: esel.value, classId: csel.value, sectionId: ssel.value || undefined });
    const dl = (action, label) => h("button", { class: "secondary", text: label, onclick: async ev => { if (!csel.value) { box.replaceChildren(msg("err", "Choose a class first.")); return; } ev.target.disabled = true; const r = await ctx.call(action, sel()); ev.target.disabled = false;
      if (r.ok) { saveB64(r.data.base64, r.data.fileName); box.replaceChildren(msg("ok", "Downloaded " + r.data.fileName + " (" + r.data.count + " students). " + (action === "marks.export" ? "It contains unpublished marks — keep it private." : "Fill only the white cells."))); } else box.replaceChildren(msg("err", r.error.message)); } });
    const readB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(f); });
    async function checkFile() {
      if (dirtyFlag && !confirm("You have unsaved marks on screen. Importing will reload the grid. Continue?")) return;
      if (!fileIn.files[0]) { box.replaceChildren(msg("err", "Choose an .xlsx file first.")); return; }
      const up = Object.assign(sel(), { fileName: fileIn.files[0].name, base64: await readB64(fileIn.files[0]) }); const r = await ctx.call("marks.importPreview", up); prevBox.replaceChildren(); if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; } box.replaceChildren(); const d = r.data;
      prevBox.append(h("div", { class: "card" }, h("h3", { text: "Preview" }), h("p", { text: d.totalRows + " student row(s). " + d.newCells + " new mark entries, " + d.overwrites + " replacing saved marks, " + d.unchanged + " unchanged, " + d.blankCells + " blank cell(s) skipped. " + d.errorCount + " problem(s)." }),
        d.errorCount ? msg("err", "Nothing can be imported until every problem is fixed. The whole file is checked; no cell is saved partially.") : msg(d.canImport ? "ok" : "info", d.canImport ? "The whole file is valid." : "Nothing to import: no new or changed marks.")));
      if (d.errors.length) { prevBox.append(h("table", {}, h("thead", {}, h("tr", {}, ["Row", "Column", "Problem"].map(x => h("th", { text: x })))), h("tbody", {}, d.errors.map(e => h("tr", {}, h("td", { text: e.row }), h("td", { text: e.column }), h("td", { text: e.message }))))));
        prevBox.append(h("p", {}, h("button", { class: "secondary", text: "Download error report (.xlsx)", onclick: async () => { const x = await ctx.call("marks.importErrorReport", up); if (x.ok) saveB64(x.data.base64, x.data.fileName); } }))); }
      if (d.changes.length) prevBox.append(h("table", {}, h("thead", {}, h("tr", {}, ["Student", "Subject", "Saved now", "After import"].map(x => h("th", { text: x })))), h("tbody", {}, d.changes.map(c => h("tr", {}, h("td", { text: c.studentId + " " + c.fullName }), h("td", { text: c.subject }), h("td", { text: c.old ? c.old.filter(v => v !== "").join(" / ") || "blank" : "—" }), h("td", { text: c.now.filter(v => v !== "").join(" / ") }))))), d.newCells + d.overwrites > 20 ? h("p", { class: "muted", text: "Showing the first 20 changes." }) : null);
      if (d.canImport) { const ok = h("input", { type: "checkbox", id: "mk_ow" });
        prevBox.append(h("p", {}, d.overwrites ? h("label", {}, ok, " I confirm replacing " + d.overwrites + " saved mark(s). Old values are kept in the mark history.") : null),
          h("p", {}, h("button", { text: "Import " + (d.newCells + d.overwrites) + " mark entries", onclick: async ev => { if (d.overwrites && !ok.checked) { box.replaceChildren(msg("err", "Tick the confirmation to replace saved marks.")); return; }
            ev.target.disabled = true; const x = await ctx.call("marks.import", Object.assign({}, up, { confirm: true, expectedNew: d.newCells, expectedOverwrites: d.overwrites, confirmOverwrite: ok.checked })); ev.target.disabled = false;
            if (x.ok) { prevBox.replaceChildren(); dirtyFlag = false; await load(x.data.created + x.data.replaced + " mark entries imported as drafts. Nothing is published."); } else box.replaceChildren(msg("err", x.error.message)); } }))); }
    }
    ctx.root.append(h("div", { class: "card" }, h("h2", { text: "Excel import / export" }), h("p", { class: "muted", text: "Uses the selectors above. Blank cells never change saved marks. Replacing saved marks needs your confirmation." }),
      h("div", { class: "actions" }, dl("marks.template", "Download template"), dl("marks.export", "Export current marks")), h("div", { class: "actions" }, fileIn, h("button", { text: "Check file", onclick: checkFile }))), prevBox);
    let prev = { y: ysel.value, e: "", c: "", s: "" }, classes = [];
    const setPrev = () => { prev = { y: ysel.value, e: esel.value, c: csel.value, s: ssel.value }; };
    const revert = () => { ysel.value = prev.y; esel.value = prev.e; csel.value = prev.c; ssel.value = prev.s; };
    async function loadYear() {
      const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]);
      esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name })));
      classes = cr.ok ? cr.data.classes : []; csel.replaceChildren(...classes.map(c => h("option", { value: c.id, text: "Class " + c.name })));
      fillSections(); setPrev(); await load();
    }
    function fillSections() { const c = classes.find(x => x.id === csel.value); ssel.replaceChildren(h("option", { value: "", text: "All sections" }), ...((c && c.sections) || []).map(s => h("option", { value: s.id, text: "Section " + s.name }))); }
    ysel.addEventListener("change", () => { if (!guard()) { revert(); return; } dirtyFlag = false; loadYear(); });
    [esel, ssel].forEach(x => x.addEventListener("change", () => { if (!guard()) { revert(); return; } dirtyFlag = false; setPrev(); load(); }));
    csel.addEventListener("change", () => { if (!guard()) { revert(); return; } dirtyFlag = false; fillSections(); setPrev(); load(); });

    async function load(note) {
      area.replaceChildren(); if (!esel.value || !csel.value) { area.append(msg("info", "This year has no classes yet.")); return; }
      const r = await ctx.call("marks.matrix", { evaluationId: esel.value, classId: csel.value, sectionId: ssel.value || undefined });
      if (!r.ok) { area.append(msg("err", r.error.message)); return; }
      render(r.data); if (note) box.replaceChildren(msg("ok", note));
    }

    function render(d) {
      const locked = d.locked, cols = d.columns, dirty = new Map(), inputs = [];        // key -> {cell, sid, subj, t, p, ver}
      const q = h("input", { type: "search", placeholder: "Search name, ID or roll", "aria-label": "Search students" }), stats = h("p", { class: "muted" });
      const rowEls = [];
      const full = (col, comp) => comp === "t" ? col.fullTheory : col.fullPractical;
      const check = (col, comp, v) => { v = v.trim(); if (v === "") return ""; if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return "Enter a number such as 27 or 27.5"; if (Number(v) > full(col, comp)) return "Cannot exceed " + full(col, comp); return ""; };
      const head1 = [h("th", { text: "Roll" }), h("th", { text: "Student ID" }), h("th", { text: "Name" }), h("th", { text: "Sec" })], head2 = [h("th"), h("th"), h("th"), h("th")];
      cols.forEach(col => {
        const both = col.componentType === "THEORY_PRACTICAL", span = both ? 2 : 1, s = d.summary.find(x => x.subjectId === col.subjectId);
        head1.push(h("th", { colspan: span, text: col.name }));
        const act = locked ? null : s.status === "SUBMITTED"
          ? h("button", { class: "secondary small", text: "Reopen", onclick: async () => { const reason = prompt("Reason for reopening " + col.name + " (recorded in the audit log):"); if (!reason) return; const x = await ctx.call("marks.reopen", { evaluationId: esel.value, classId: csel.value, subjectId: col.subjectId, reason }); if (x.ok) load(col.name + " reopened."); else box.replaceChildren(msg("err", x.error.message)); } })
          : h("button", { class: "small", text: "Submit", onclick: async () => { if (dirtyFlag) { box.replaceChildren(msg("err", "Save your changes before submitting.")); return; } if (!confirm("Submit " + col.name + " for all sections of this class? Submitted marks are locked until reopened.")) return;
              const x = await ctx.call("marks.submit", { evaluationId: esel.value, classId: csel.value, subjectIds: [col.subjectId] }); if (x.ok) load(col.name + " submitted."); else box.replaceChildren(msg("err", x.error.message)); } });
        head2.push(h("th", { colspan: span, class: "muted" }, s.status === "SUBMITTED" ? h("span", { class: "pill ok", text: "Submitted" }) : null, h("div", { text: s.completed + "/" + s.total + " (" + (s.total ? Math.round(100 * s.completed / s.total) : 0) + "%)", "data-sub": col.subjectId }), act));
      });
      head1.push(h("th", { text: "" })); head2.push(h("th"));
      const sub = [h("th"), h("th"), h("th"), h("th")];
      cols.forEach(col => { if (col.componentType === "THEORY_PRACTICAL") sub.push(h("th", { text: "Th /" + col.fullTheory }), h("th", { text: "Pr /" + col.fullPractical })); else sub.push(h("th", { text: (col.componentType === "THEORY" ? "Th /" + col.fullTheory : "Pr /" + col.fullPractical) })); });
      sub.push(h("th"));

      const body = h("tbody");
      d.students.forEach((s, ri) => {
        const tr = h("tr", { "data-sid": s.studentId }, h("td", { text: s.rollNo }), h("td", { text: s.studentId }), h("td", { text: s.fullName }), h("td", { text: s.sectionName }));
        const rowInputs = [];
        cols.forEach(col => {
          const c = s.cells[col.subjectId] || {}, sub = d.summary.find(x => x.subjectId === col.subjectId), lockedCol = locked || sub.status === "SUBMITTED";
          ["t", "p"].forEach(comp => {
            const applicable = comp === "t" ? col.componentType !== "PRACTICAL" : col.componentType !== "THEORY"; if (!applicable) return;
            const key = s.studentId + "|" + col.subjectId, orig = num(comp === "t" ? c.t : c.p);
            const inp = h("input", { value: orig, inputmode: "decimal", size: 4, class: "mk", disabled: lockedCol, "aria-label": s.fullName + " " + col.name + (col.componentType === "THEORY_PRACTICAL" ? (comp === "t" ? " theory" : " practical") : ""), "data-col": col.subjectId + comp });
            inp.dataset.orig = orig;
            inp.addEventListener("input", () => {
              const e = check(col, comp, inp.value); inp.classList.toggle("bad", !!e); inp.title = e; inp.setAttribute("aria-invalid", e ? "true" : "false");
              const rec = dirty.get(key) || { sid: s.studentId, subj: col.subjectId, ver: c.v || "", t: num(c.t), p: num(c.p) }; rec[comp] = inp.value.trim(); dirty.set(key, rec);
              const same = rec.t === num(c.t) && rec.p === num(c.p); if (same) dirty.delete(key);
              dirtyFlag = dirty.size > 0; inp.classList.toggle("changed", inp.value.trim() !== inp.dataset.orig); status(); persistDraft();
            });
            inp.addEventListener("keydown", ev => {                          // spreadsheet keys: Enter/Down = next row, Up = previous row
              const dir = ev.key === "Enter" || ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0; if (!dir) return;
              ev.preventDefault(); let i = ri + dir; while (rowEls[i] && rowEls[i].hidden) i += dir; const nx = rowEls[i] && rowEls[i].querySelector('input[data-col="' + inp.dataset.col + '"]'); if (nx && !nx.disabled) { nx.focus(); nx.select(); }
            });
            rowInputs.push(inp); inputs.push({ inp, col, comp }); tr.append(h("td", {}, inp));
          });
        });
        tr.append(h("td", {}, h("button", { class: "secondary small", text: "History", onclick: () => history(s) })));
        rowEls.push(tr); body.append(tr);
      });
      function status() {
        const total = d.classStudentCount * cols.length, done = d.summary.reduce((a, s) => a + s.completed, 0);
        stats.textContent = d.students.length + " student(s) shown of " + d.classStudentCount + " in class · overall completion " + (total ? Math.round(100 * done / total) : 0) + "% · missing " + (total - done) + " subject entries · " + dirty.size + " unsaved cell group(s)";
      }
      q.addEventListener("input", () => { const k = q.value.trim().toLowerCase(); d.students.forEach((s, i) => { rowEls[i].hidden = !!k && !(s.fullName.toLowerCase().includes(k) || String(s.studentId).toLowerCase().includes(k) || String(s.rollNo) === k); }); });
      const localInvalid = () => inputs.filter(x => !x.inp.disabled && check(x.col, x.comp, x.inp.value));
      // Browser-only safety copy of unsaved marks (this tab's sessionStorage; cleared when the tab closes or the marks are saved). Holds student IDs and typed values only.
      const dKey = "srms.draft." + esel.value + "." + csel.value;
      const store = { get() { try { return JSON.parse(sessionStorage.getItem(dKey) || "null"); } catch (e) { return null; } }, set(v) { try { if (v) sessionStorage.setItem(dKey, JSON.stringify(v)); else sessionStorage.removeItem(dKey); } catch (e) {} } };
      function persistDraft() { const o = {}; inputs.forEach(x => { const tr = x.inp.closest("tr"); if (tr && x.inp.value.trim() !== x.inp.dataset.orig) o[tr.dataset.sid + "|" + x.inp.dataset.col] = x.inp.value.trim(); }); store.set(Object.keys(o).length ? o : null); }
      if (!locked) { const dr = store.get(); if (dr && Object.keys(dr).length) { const n = Object.keys(dr).length; const old = document.getElementById("draftBanner"); if (old) old.remove();
        box.append(h("div", { class: "msg info", id: "draftBanner", role: "status" }, "Unsaved marks from earlier were found in this browser (" + n + " cell(s)). ",
          h("button", { id: "draftRestore", class: "small", text: "Restore them", onclick: () => { let k = 0; inputs.forEach(x => { const tr = x.inp.closest("tr"), v = tr && dr[tr.dataset.sid + "|" + x.inp.dataset.col]; if (v !== undefined && !x.inp.disabled) { x.inp.value = v; x.inp.dispatchEvent(new Event("input")); k++; } }); document.getElementById("draftBanner").remove(); box.append(msg("info", k + " cell(s) restored. Review them, then press Save.")); } }), " ",
          h("button", { id: "draftDiscard", class: "secondary small", text: "Discard", onclick: () => { store.set(null); document.getElementById("draftBanner").remove(); } }))); } }
      const collect = () => [...dirty.values()].map(r => ({ studentId: r.sid, subjectId: r.subj, theory: r.t === undefined ? "" : r.t, practical: r.p === undefined ? "" : r.p, baseVersion: r.ver }));
      async function save() {
        if (!dirty.size) { box.replaceChildren(msg("info", "No changes to save.")); return; }
        if (localInvalid().length) { box.replaceChildren(msg("err", localInvalid().length + " cell(s) are invalid (highlighted). Fix them before saving.")); localInvalid()[0].inp.focus(); return; }
        const x = await ctx.call("marks.save", { evaluationId: esel.value, classId: csel.value, cells: collect() });
        if (x.ok) { dirtyFlag = false; store.set(null); await load("Draft saved (" + (x.data.created + x.data.changed) + " cell(s) changed). Nothing is published."); return; }
        box.replaceChildren(msg("err", x.error.message)); (x.error.details || []).forEach(dt => { const el = body.querySelector('tr[data-sid="' + CSS.escape(dt.studentId) + '"] input[data-col^="' + CSS.escape(dt.subjectId) + '"]'); if (el) { el.classList.add("bad"); el.title = dt.message; } });
      }
      async function validateAll() {
        const bad = localInvalid(); const x = await ctx.call("marks.validate", { evaluationId: esel.value, classId: csel.value });
        box.replaceChildren(!x.ok ? msg("err", x.error.message) : msg(bad.length || !x.data.complete ? "err" : "ok", (bad.length ? bad.length + " unsaved cell(s) are invalid. " : "") + "Saved marks: " + x.data.missing + " missing, " + x.data.invalid + " above full marks across " + x.data.students + " student(s)." + (x.data.complete && !bad.length ? " Everything is complete and valid." : "")));
        if (bad[0]) bad[0].inp.focus();
      }
      async function history(s) {
        const dlg = h("dialog", {}, h("h2", { text: "Mark history — " + s.fullName })), list = h("div"); dlg.append(list, h("div", { class: "actions" }, h("button", { text: "Close", onclick: () => { dlg.close(); dlg.remove(); } })));
        document.body.append(dlg); dlg.showModal(); list.append(msg("info", "Loading…"));
        const res = await Promise.all(cols.map(col => ctx.call("marks.history", { evaluationId: esel.value, studentId: s.studentId, subjectId: col.subjectId }).then(r => ({ col, h: r.ok ? r.data.history : [] }))));
        list.replaceChildren(); const any = res.filter(x => x.h.length);
        if (!any.length) list.append(h("p", { class: "muted", text: "No edits recorded for this student. History starts when a saved mark is changed." }));
        any.forEach(x => list.append(h("h3", { text: x.col.name }), h("ul", {}, x.h.map(e => h("li", { text: e.timestamp.replace("T", " ").slice(0, 16) + " — " + [["Theory", e.oldTheory, e.newTheory], ["Practical", e.oldPractical, e.newPractical]].filter(z => String(z[1]) !== String(z[2])).map(z => z[0] + " " + (z[1] === "" ? "blank" : z[1]) + " → " + (z[2] === "" ? "blank" : z[2])).join(", ") + " (" + e.actor + ")" })))));
      }
      area.append(h("div", { class: "card" }, locked ? msg("info", "Locked: published or archived. View only.") : null,
        h("div", { class: "actions" }, q, locked ? null : h("button", { text: "Save draft", onclick: save }), h("button", { class: "secondary", text: "Validate all", onclick: validateAll }),
          h("span", { class: "muted", text: d.evaluation.marksDeadline ? "Marks deadline: " + d.evaluation.marksDeadline : "" })), stats,
        h("p", { class: "muted", text: "Leave a box blank if marks are not entered yet — blank is never counted as zero. Enter/↓ moves down, ↑ moves up. Submitting a subject locks it until reopened; nothing is published from here." }),
        h("div", { style: "overflow:auto;max-height:70vh" }, h("table", { class: "matrix" }, h("thead", {}, h("tr", {}, head1), h("tr", {}, sub), h("tr", {}, head2)), body))));
      status();
    }
    loadYear();
  }
  window.PAGES.marks = marks;
})();
