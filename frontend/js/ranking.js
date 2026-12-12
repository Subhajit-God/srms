// Ranking & merit list (stage 14). Ties are flagged, never broken silently; manual resolution needs a reason and password re-entry.
(function () {
  const { h, msg, field, select, reauth } = window.UI;
  async function ranking(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    const years = yr.data.years; if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), kind = select([["evaluation", "Evaluation merit list"], ["year", "Academic-year merit list"]], "evaluation"),
      esel = select([], ""), csel = select([], ""), ssel = select([["", "All sections"]], ""), scope = select([["", "Scope from Settings"], ["CLASS", "Whole class"], ["SECTION", "Class + section"]], "");
    const box = h("div", { "aria-live": "polite" }), area = h("div"); let classes = [];
    const bar = h("div", { class: "tabs", role: "tablist" }); let tab = "list";
    [["list", "Merit list"], ["toppers", "Toppers"], ["overall", "Overall (same full marks)"]].forEach(([k, l]) => bar.append(h("button", { role: "tab", text: l, "aria-selected": String(k === tab), onclick: () => { tab = k; [...bar.children].forEach((b, i) => b.setAttribute("aria-selected", String(["list", "toppers", "overall"][i] === k))); load(); } })));
    ctx.root.append(h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, "rk_y"), field("List", kind, "rk_k"), field("Evaluation", esel, "rk_e"), field("Class", csel, "rk_c"), field("Section", ssel, "rk_s"), field("Ranking scope", scope, "rk_sc"))), bar, box, area);
    async function loadYear() {
      const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]);
      esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name }))); classes = cr.ok ? cr.data.classes : [];
      csel.replaceChildren(...classes.map(c => h("option", { value: c.id, text: "Class " + c.name }))); fillSec(); await load();
    }
    const fillSec = () => { const c = classes.find(x => x.id === csel.value); ssel.replaceChildren(h("option", { value: "", text: "All sections" }), ...((c && c.sections) || []).map(s => h("option", { value: s.id, text: "Section " + s.name }))); };
    ysel.addEventListener("change", loadYear); csel.addEventListener("change", () => { fillSec(); load(); }); [kind, esel, ssel, scope].forEach(x => x.addEventListener("change", () => load()));
    const save64 = (b64, name, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
    const params = () => ({ kind: kind.value, evaluationId: esel.value, classId: csel.value, sectionId: ssel.value || undefined, scope: scope.value || undefined });
    const table = (heads, rows) => h("div", { style: "overflow:auto" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { text: x })))), h("tbody", {}, rows)));
    async function load(note) {
      area.replaceChildren(); box.replaceChildren(); if (!csel.value) { area.append(msg("info", "This year has no classes yet.")); return; }
      if (tab === "toppers") return toppers(); if (tab === "overall") return overall();
      const r = await ctx.call("ranking.list", params()); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data, unresolved = d.ties.filter(t => !t.resolved);
      const trs = d.rows.map(x => h("tr", { class: x.isTie ? "tie" : "" }, h("td", { text: x.rank + (x.isTie ? " (tie)" : "") }), h("td", { text: x.fullName }), h("td", { text: x.studentId }), h("td", { text: x.className }), h("td", { text: x.sectionName }), h("td", { text: x.rollNo }), h("td", { text: x.total }), h("td", { text: x.fullMarks }), h("td", { text: x.percentage + "%" }), h("td", { text: x.grade }), h("td", { text: x.resolved ? "Tie resolved manually" : x.isTie ? "Tie — needs review" : "" })));
      area.append(h("div", { class: "card" }, h("h2", { text: (d.kind === "year" ? "Academic-year merit list" : d.evaluation.name + " merit list") + " — Class " + d.class.name }),
        h("p", {}, d.eligible + " ranked, " + d.ineligible + " not ranked (marks incomplete)."), h("p", { class: "muted", text: d.note }),
        d.meritListPublic ? msg("info", "Public merit list is switched ON in Settings.") : h("p", { class: "muted", text: "Merit lists are private (not shown publicly)." }),
        unresolved.length ? msg("err", unresolved.length + " tie(s) need your review. Tied students share a rank until you resolve them.") : null,
        h("div", { class: "actions" }, h("button", { class: "secondary", text: "Download PDF", onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("ranking.pdf", params()); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName, "application/pdf"); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + "."), ...(x.data.warnings || []).map(w => msg("info", w))); } else box.replaceChildren(msg("err", x.error.message)); } }),
          h("button", { class: "secondary", text: "Export Excel", onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("ranking.export", params()); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + ". Keep it private.")); } else box.replaceChildren(msg("err", x.error.message)); } }))),
        d.kind === "evaluation" ? ties(d) : null, h("div", { class: "card" }, table(["Rank", "Name", "Student ID", "Class", "Sec", "Roll", "Total", "Full", "%", "Grade", ""], trs)));
      if (note) box.replaceChildren(msg("ok", note));
    }
    function ties(d) {
      if (!d.ties.length) return null; const names = {}; d.rows.forEach(x => names[x.studentId] = x.fullName);
      return h("div", { class: "card" }, h("h3", { text: "Ties" }), ...d.ties.map(t => h("div", { class: "actions" }, h("span", { text: "Rank " + t.rank + (t.sectionName ? " (Section " + t.sectionName + ")" : "") + ": " + t.members.map(m => names[m] || m).join(", ") + (t.resolved ? " — resolved" : t.outdatedResolution ? " — earlier resolution no longer applies" : " — unresolved") }),
        h("button", { class: "secondary small", text: t.resolved ? "Change / remove" : "Resolve", onclick: () => resolve(t, names) }))));
    }
    function resolve(t, names) {
      let order = t.members.slice(); const list = h("ol"), reason = h("input", { placeholder: "Reason (required, min 5 characters)", "aria-label": "Reason" }), err = h("div", { "aria-live": "polite" });
      const draw = () => list.replaceChildren(...order.map((m, i) => h("li", {}, (names[m] || m) + " (" + m + ") ", h("button", { class: "secondary small", text: "Up", disabled: i === 0, onclick: () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; draw(); } }), h("button", { class: "secondary small", text: "Down", disabled: i === order.length - 1, onclick: () => { [order[i + 1], order[i]] = [order[i], order[i + 1]]; draw(); } })))); draw();
      const dlg = h("dialog", {}, h("h2", { text: "Resolve tie at rank " + t.rank }), h("p", { class: "muted", text: "Put the students in the order they should rank. This is recorded with your reason in the audit log." }), list, field("Reason", reason, "rk_reason"), err,
        h("div", { class: "actions" }, h("button", { text: "Save order", onclick: async () => { if (!(await reauth(ctx.api, ctx.session))) return; const x = await ctx.call("ranking.resolveTie", Object.assign(params(), { order: order, reason: reason.value })); if (x.ok) { dlg.close(); dlg.remove(); load("Tie resolved and recorded."); } else err.replaceChildren(msg("err", x.error.message)); } }),
          t.resolved ? h("button", { class: "danger", text: "Remove resolution", onclick: async () => { if (!reason.value || reason.value.length < 5) { err.replaceChildren(msg("err", "Enter a reason first.")); return; } if (!(await reauth(ctx.api, ctx.session))) return; const x = await ctx.call("ranking.clearResolution", Object.assign(params(), { studentId: t.members[0], reason: reason.value })); if (x.ok) { dlg.close(); dlg.remove(); load("Resolution removed."); } else err.replaceChildren(msg("err", x.error.message)); } }) : null,
          h("button", { class: "secondary", text: "Cancel", onclick: () => { dlg.close(); dlg.remove(); } })));
      document.body.append(dlg); dlg.showModal();
    }
    async function toppers() {
      const r = await ctx.call("ranking.toppers", params()); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data, nm = x => x.fullName + (x.tie ? " (tie)" : "") + " — " + (x.percentage != null ? x.percentage + "%" : "");
      area.append(h("div", { class: "card" }, h("h2", { text: "Toppers — Class " + d.class.name + ", " + d.evaluation }), h("h3", { text: "Class topper" }), h("p", { text: d.classTopper.map(nm).join("; ") || "No one is ranked yet." }),
        h("h3", { text: "Section toppers" }), ...d.sectionToppers.map(s => h("p", { text: "Section " + s.sectionName + ": " + (s.toppers.map(nm).join("; ") || "—") })),
        h("h3", { text: "Subject toppers" }), ...d.subjectToppers.map(s => h("p", { text: s.subject + ": " + (s.toppers.map(x => x.fullName + " (" + x.obtained + "/" + x.full + ")").join("; ") || "—") })),
        h("h3", { text: "Evaluation-wise toppers (class)" }), ...d.evaluationToppers.map(e => h("p", { text: e.evaluation + ": " + (e.toppers.map(nm).join("; ") || "—") }))));
    }
    async function overall() {
      const r = await ctx.call("ranking.overall", { evaluationId: esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      area.append(h("div", { class: "card" }, h("h2", { text: "Overall merit — " + d.evaluation.name }), h("p", { class: "muted", text: d.note })), ...(d.groups.length ? d.groups.map(g => h("div", { class: "card" }, h("h3", { text: "Classes " + g.classes.join(", ") + " — full marks " + g.fullMarks }),
        table(["Rank", "Name", "Student ID", "Class", "Sec", "Total", "%", "Grade"], g.rows.map(x => h("tr", { class: x.isTie ? "tie" : "" }, h("td", { text: x.rank + (x.isTie ? " (tie)" : "") }), h("td", { text: x.fullName }), h("td", { text: x.studentId }), h("td", { text: x.className }), h("td", { text: x.sectionName }), h("td", { text: x.total }), h("td", { text: x.percentage + "%" }), h("td", { text: x.grade })))))) : [msg("info", "No student has complete marks yet.")]));
    }
    loadYear();
  }
  window.PAGES.ranking = ranking;
})();
