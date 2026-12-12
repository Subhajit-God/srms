// Evaluation setup (stage 9): dates, deadlines, status and full marks per class + subject. The server validates everything.
(function () {
  const { h, msg, field, select } = window.UI;
  const COMP = { THEORY: "Theory", PRACTICAL: "Practical", THEORY_PRACTICAL: "Theory + Practical" };

  async function evaluations(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    const years = yr.data.years;
    if (!years.length) { ctx.root.append(msg("info", "Create an academic year first (Academic Year page).")); return; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : y.status === "ARCHIVED" ? " (archived)" : "")]), (years.find(y => y.isActive) || years[0]).id);
    const area = h("div"); ctx.root.append(h("div", { class: "card" }, field("Academic year", ysel, "ev_year")), area);
    ysel.addEventListener("change", load); load();

    async function load() {
      area.replaceChildren();
      const r = await ctx.call("evaluations.list", { academicYearId: ysel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; }
      const archived = r.data.academicYear.status !== "OPEN", evs = r.data.evaluations, box = h("div", { "aria-live": "polite" });
      if (archived) area.append(msg("info", "This year is archived. Settings are shown but cannot be changed."));
      const cards = evs.map(e => {
        const ex = h("input", { type: "date", value: e.examDate, disabled: archived, "aria-label": "Exam date" }), dl = h("input", { type: "date", value: e.marksDeadline, disabled: archived, "aria-label": "Marks deadline" });
        return h("div", { class: "card" }, h("h2", { text: e.name }), h("p", {}, h("span", { class: "pill " + (e.status === "PUBLISHED" ? "ok" : ""), text: e.status }), " Default full marks per subject: " + e.defaultTotal + (e.customConfigRows ? " · " + e.customConfigRows + " custom subject setting(s)" : "")),
          h("div", { class: "actions" }, field("Exam date", ex, "ex" + e.sequence), field("Marks deadline", dl, "dl" + e.sequence),
            h("button", { text: "Save dates", disabled: archived, onclick: async () => { const x = await ctx.call("evaluations.update", { evaluationId: e.id, examDate: ex.value, marksDeadline: dl.value }); box.replaceChildren(x.ok ? msg("ok", "Dates saved for " + e.name + ".") : msg("err", x.error.message)); } }),
            h("button", { class: "secondary", text: "Configure full marks", onclick: () => configure(e) })));
      });
      const cfgArea = h("div");
      area.append(box, ...cards, cfgArea, defaultsCard());

      async function configure(e, note) {
        cfgArea.replaceChildren(); const c = await ctx.call("evalConfig.get", { evaluationId: e.id }); if (!c.ok) { cfgArea.append(msg("err", c.error.message)); return; }
        const d = c.data, locked = d.evaluation.locked, b2 = h("div", { "aria-live": "polite" }); if (note) b2.append(msg("ok", note));
        cfgArea.append(h("h2", { text: "Full marks — " + d.evaluation.name }), locked ? msg("info", "Locked: published or archived. View only.") : null, b2);
        d.classes.forEach(cl => {
          const inputs = cl.subjects.map(s => {
            const t = h("input", { type: "number", min: 0, max: 500, value: s.theory, disabled: locked || s.componentType === "PRACTICAL", "aria-label": s.name + " theory full marks" });
            const p = h("input", { type: "number", min: 0, max: 500, value: s.practical, disabled: locked || s.componentType === "THEORY", "aria-label": s.name + " practical full marks" });
            return { s, t, p };
          });
          const tot = h("strong", { text: cl.totalFullMarks });
          const recalc = () => { tot.textContent = inputs.reduce((a, i) => a + (Number(i.t.value) || 0) + (Number(i.p.value) || 0), 0); };
          inputs.forEach(i => [i.t, i.p].forEach(x => x.addEventListener("input", recalc)));
          const others = d.classes.filter(o => o.id !== cl.id), from = select(others.map(o => [o.id, "Class " + o.name]), others[0] && others[0].id);
          cfgArea.append(h("div", { class: "card" }, h("h3", { text: "Class " + cl.name }),
            h("div", { style: "overflow-x:auto" }, h("table", {}, h("thead", {}, h("tr", {}, ["Subject", "Component", "Theory", "Practical", ""].map(x => h("th", { text: x })))),
              h("tbody", {}, inputs.map(i => h("tr", {}, h("td", { text: i.s.name }), h("td", { text: COMP[i.s.componentType] }), h("td", {}, i.t), h("td", {}, i.p),
                h("td", { text: i.s.needsReview ? "Component changed — review" : i.s.isDefault ? "default" : "custom" })))))),
            h("p", {}, "Total full marks: ", tot),
            locked ? null : h("div", { class: "actions" },
              h("button", { text: "Save class " + cl.name, onclick: async () => { const x = await ctx.call("evalConfig.save", { evaluationId: e.id, classId: cl.id, items: inputs.map(i => ({ subjectId: i.s.subjectId, theoryFullMarks: i.t.value === "" ? 0 : i.t.value, practicalFullMarks: i.p.value === "" ? 0 : i.p.value })) }); if (x.ok) configure(e, "Class " + cl.name + " saved."); else b2.replaceChildren(msg("err", x.error.message)); } }),
              h("button", { class: "secondary", text: "Reset to defaults", onclick: async () => { if (!confirm("Reset class " + cl.name + " to the default full marks?")) return; const x = await ctx.call("evalConfig.reset", { evaluationId: e.id, classId: cl.id }); if (x.ok) configure(e, "Class " + cl.name + " reset to defaults."); else b2.replaceChildren(msg("err", x.error.message)); } }),
              others.length ? h("span", {}, from, h("button", { class: "secondary", text: "Copy from this class", onclick: async () => { const x = await ctx.call("evalConfig.copy", { evaluationId: e.id, fromClassId: from.value, toClassId: cl.id }); if (x.ok) configure(e, "Copied to class " + cl.name + "."); else b2.replaceChildren(msg("err", x.error.message)); } })) : null)));
        });
      }
      function defaultsCard() {
        const ins = evs.map(e => h("input", { type: "number", min: 1, max: 500, value: e.defaultTotal, "aria-label": "Default for " + e.name })), b3 = h("div", { "aria-live": "polite" });
        return h("div", { class: "card" }, h("h2", { text: "Default full marks" }), h("p", { class: "muted", text: "Used for every subject without its own setting. Theory + Practical subjects split the default in half. Existing custom settings are not changed." }),
          h("div", { class: "actions" }, ins.map((i, k) => field(evs[k].name, i, "dflt" + k)), h("button", { text: "Save defaults", onclick: async () => { const x = await ctx.call("settings.save", { key: "evaluationDefaultMarks", value: ins.map(i => i.value) }); b3.replaceChildren(x.ok ? msg("ok", "Defaults saved.") : msg("err", x.error.message)); if (x.ok) load(); } })), b3);
      }
    }
  }
  window.PAGES.evaluations = evaluations;
})();
