// Examinations (stage 21): timetable, rooms, seating, exam-day attendance; answer-script custody; teacher tracker. Plain text only.
(function () {
  const { h, msg, field, select } = window.UI;
  const td = v => h("td", { text: v === null || v === undefined || v === "" ? "—" : String(v) });
  const table = (heads, rows, id) => h("div", { style: "overflow:auto" }, h("table", id ? { id: id } : {}, h("thead", {}, h("tr", {}, heads.map(x => h("th", { text: x })))), h("tbody", {}, rows)));
  const save64 = (b64, name) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a], { type: "application/pdf" })), l = h("a", { href: u, download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); };
  const STATE = { NOT_RECEIVED: "Not received", RECEIVED: "Received", WITH_TEACHER: "With teacher", RETURNED: "Returned", ACKNOWLEDGED: "Acknowledged" };
  async function ctxBase(ctx, id) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return null; }
    const years = yr.data.years; if (!years.length) { ctx.root.append(msg("info", "Create an academic year first.")); return null; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id), esel = select([], "");
    return { ysel, esel, classes: [], async load() { const [er, cr] = await Promise.all([ctx.call("evaluations.list", { academicYearId: ysel.value }), ctx.call("classes.list", { academicYearId: ysel.value })]); esel.replaceChildren(...(er.ok ? er.data.evaluations : []).map(e => h("option", { value: e.id, text: e.name }))); this.classes = cr.ok ? cr.data.classes : []; },
      bar() { return h("div", { class: "card" }, h("div", { class: "actions" }, field("Academic year", ysel, id + "_y"), field("Evaluation", esel, id + "_e"))); } };
  }
  const pdfBtn = (ctx, box, label, action, params) => h("button", { class: "secondary", text: label, onclick: async ev => { ev.target.disabled = true; const x = await ctx.call(action, params()); ev.target.disabled = false; if (x.ok) { save64(x.data.base64, x.data.fileName); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + ".")); } else box.replaceChildren(msg("err", x.error.message)); } });

  async function exams(ctx) {
    const B = await ctxBase(ctx, "ex"); if (!B) return; const box = h("div", { "aria-live": "polite" }), area = h("div"), tabs = h("div", { class: "actions" }); let tab = "timetable";
    ctx.root.append(h("h1", { text: "Examinations" }), B.bar(), tabs, box, area);
    [["timetable", "Time table"], ["rooms", "Rooms"], ["seating", "Seating plans"], ["attendance", "Exam attendance"]].forEach(t => tabs.append(h("button", { class: "secondary", id: "extab_" + t[0], text: t[1], onclick: () => { tab = t[0]; draw(); } })));
    const say = (c, t) => box.replaceChildren(msg(c, t));
    async function draw() { area.replaceChildren(); box.replaceChildren(); if (tab === "rooms") return rooms(); if (!B.esel.value) { area.append(msg("info", "No evaluations in this year.")); return; } return ({ timetable, seating, attendance })[tab](); }
    async function rooms() {
      const r = await ctx.call("rooms.list", {}); if (!r.ok) { area.append(msg("err", r.error.message)); return; }
      const n = h("input", { maxlength: 40 }), c = h("input", { type: "number", min: 1, max: 500 });
      area.append(h("div", { class: "card" }, h("h2", { text: "Rooms" }), h("div", { class: "actions" }, field("Room name", n, "rm_n"), field("Seats", c, "rm_c"), h("button", { id: "rmAdd", text: "Add room", onclick: async () => { const x = await ctx.call("rooms.save", { name: n.value, capacity: Number(c.value) }); if (x.ok) { await draw(); say("ok", "Room added."); } else say("err", x.error.message); } })),
        r.data.rooms.length ? table(["Room", "Seats", "Status", "Seats used by plans", ""], r.data.rooms.map(m => h("tr", {}, td(m.name), td(m.capacity), td(m.status), td(m.allocations), h("td", {}, h("button", { class: "danger", text: "Delete", "aria-label": "Delete room " + m.name, onclick: async () => { if (!confirm("Delete this room?")) return; const x = await ctx.call("rooms.delete", { id: m.id }); if (x.ok) draw(); else say("err", x.error.message); } }))))) : h("p", { class: "muted", text: "No rooms yet." })));
    }
    async function timetable() {
      const r = await ctx.call("timetable.list", { evaluationId: B.esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; }
      const cs = select(B.classes.map(c => [c.id, c.name]), ""), sub = select([], ""), d = h("input", { type: "date" }), s = h("input", { type: "time" }), e = h("input", { type: "time" }), rm = h("input", { maxlength: 40 }), ins = h("input", { maxlength: 300 });
      const fillSub = () => { const c = B.classes.find(x => x.id === cs.value); sub.replaceChildren(...((c && c.subjects) || []).map(x => h("option", { value: x.subjectId, text: x.name }))); }; cs.addEventListener("change", fillSub); fillSub();
      area.append(h("div", { class: "card" }, h("h2", { text: "Add a paper" }), h("div", { class: "actions" }, field("Class", cs, "tt_c"), field("Subject", sub, "tt_s"), field("Date", d, "tt_d"), field("Start", s, "tt_st"), field("End", e, "tt_en"), field("Room (optional)", rm, "tt_r"), field("Instructions (optional)", ins, "tt_i"),
        h("button", { id: "ttAdd", text: "Add paper", onclick: async () => { const x = await ctx.call("timetable.save", { evaluationId: B.esel.value, classId: cs.value, subjectId: sub.value, date: d.value, startTime: s.value, endTime: e.value, room: rm.value, instructions: ins.value }); if (x.ok) { await draw(); say("ok", "Paper added."); } else say("err", x.error.message); } }))),
        h("div", { class: "card" }, h("h2", { text: "Time table" }), r.data.issues.length ? r.data.issues.map(i => msg("err", i)) : null,
          r.data.entries.length ? table(["Date", "Day", "Time", "Class", "Subject", "Room", ""], r.data.entries.map(t => h("tr", {}, td(t.date), td(t.day), td(t.startTime + " – " + t.endTime), td(t.className), td(t.subject), td(t.room), h("td", {}, h("button", { class: "danger", text: "Delete", "aria-label": "Delete paper " + t.subject + " class " + t.className, onclick: async () => { if (!confirm("Delete this paper? Its seating plan and exam attendance are removed too.")) return; const x = await ctx.call("timetable.delete", { id: t.id }); if (x.ok) draw(); else say("err", x.error.message); } })))), "ttTable") : h("p", { class: "muted", text: "No papers yet." }),
          h("div", { class: "actions" }, pdfBtn(ctx, box, "Download time table (PDF)", "timetable.pdf", () => ({ evaluationId: B.esel.value }))),
          r.data.subjectsWithoutPaper.length ? h("p", { class: "muted", text: r.data.subjectsWithoutPaper.length + " class-subjects have no paper yet." }) : null));
    }
    async function seating() {
      const r = await ctx.call("timetable.list", { evaluationId: B.esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const rr = await ctx.call("rooms.list", {}); const rooms = rr.ok ? rr.data.rooms.filter(x => x.status === "ACTIVE") : [];
      const checks = r.data.entries.map(t => ({ t, c: h("input", { type: "checkbox", "aria-label": "Include " + t.subject + " class " + t.className })})), rchecks = rooms.map(x => ({ x, c: h("input", { type: "checkbox", "aria-label": "Use room " + x.name })})), mode = select([["ROLL", "Class by class, in roll order"], ["MIXED", "Mix classes so neighbours differ"]], "ROLL"), out = h("div");
      const args = () => ({ timetableIds: checks.filter(k => k.c.checked).map(k => k.t.id), roomIds: rchecks.filter(k => k.c.checked).map(k => k.x.id), mode: mode.value });
      area.append(h("div", { class: "card" }, h("h2", { text: "Seating plan" }), h("p", { class: "muted", text: "Choose papers held at the same time (same date), the rooms to use, and how to seat students." }), h("h3", { text: "Papers" }), checks.map(k => h("label", {}, k.c, " " + k.t.date + " " + k.t.startTime + " — Class " + k.t.className + " " + k.t.subject)), h("h3", { text: "Rooms" }), rooms.length ? rchecks.map(k => h("label", {}, k.c, " " + k.x.name + " (" + k.x.capacity + " seats)")) : h("p", { class: "muted", text: "Add rooms first." }), field("Seating style", mode, "st_m"),
        h("div", { class: "actions" }, h("button", { id: "stPrev", class: "secondary", text: "Preview", onclick: async () => { const x = await ctx.call("seating.preview", args()); out.replaceChildren(x.ok ? msg("info", x.data.students + " students: " + x.data.rooms.filter(m => m.seated).map(m => m.name + " " + m.seated).join(", ") + ". Nothing is saved yet.") : msg("err", x.error.message)); } }),
          h("button", { id: "stSave", text: "Save seating plan", onclick: async () => { const x = await ctx.call("seating.save", args()); if (x.ok) { await draw(); say("ok", "Seating plan saved."); } else out.replaceChildren(msg("err", x.error.message)); } })), out),
        h("div", { class: "card" }, h("h3", { text: "Saved plans" }), r.data.entries.length ? r.data.entries.map(t => h("div", { class: "actions" }, h("span", { text: t.date + " Class " + t.className + " " + t.subject }), pdfBtn(ctx, box, "PDF", "seating.pdf", () => ({ timetableId: t.id })), h("button", { class: "secondary", text: "Clear plan", onclick: async () => { if (!confirm("Remove this seating plan?")) return; const x = await ctx.call("seating.clear", { timetableId: t.id }); if (x.ok) say("ok", "Plan cleared."); else say("err", x.error.message); } }))) : h("p", { class: "muted", text: "No papers yet." })));
    }
    async function attendance() {
      const r = await ctx.call("timetable.list", { evaluationId: B.esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const ps = select(r.data.entries.map(t => [t.id, t.date + " Class " + t.className + " " + t.subject]), ""), grid = h("div");
      async function loadG() { grid.replaceChildren(); if (!ps.value) { grid.append(msg("info", "No papers yet.")); return; } const x = await ctx.call("examAttendance.get", { timetableId: ps.value }); if (!x.ok) { grid.append(msg("err", x.error.message)); return; }
        const sels = x.data.rows.map(s => ({ s, sel: select([["", "Not marked"], ["PRESENT", "Present"], ["ABSENT", "Absent"]], s.status) })); sels.forEach(k => k.sel.setAttribute("aria-label", "Status of " + k.s.fullName));
        grid.append(h("p", { class: "muted", text: x.data.marked + " marked, " + x.data.absent + " absent. Unmarked students are not treated as absent." }), table(["Roll", "Name", "Status"], sels.map(k => h("tr", {}, td(k.s.rollNo), td(k.s.fullName), h("td", {}, k.sel)))),
          h("button", { id: "eaSave", text: "Save attendance", onclick: async () => { const en = sels.filter(k => k.sel.value).map(k => ({ studentId: k.s.studentId, status: k.sel.value })); if (!en.length) { say("err", "Mark at least one student."); return; } const y = await ctx.call("examAttendance.save", { timetableId: ps.value, entries: en }); if (y.ok) { say("ok", "Saved."); loadG(); } else say("err", y.error.message); } })); }
      ps.addEventListener("change", loadG); area.append(h("div", { class: "card" }, h("h2", { text: "Exam-day attendance" }), field("Paper", ps, "ea_p"), grid)); loadG();
    }
    B.ysel.addEventListener("change", async () => { await B.load(); draw(); }); B.esel.addEventListener("change", draw); await B.load(); draw();
  }

  async function scripts(ctx) {
    const B = await ctxBase(ctx, "sc"); if (!B) return; const box = h("div", { "aria-live": "polite" }), area = h("div"), csel = select([], ""), say = (c, t) => box.replaceChildren(msg(c, t));
    ctx.root.append(h("h1", { text: "Answer Scripts" }), h("p", { class: "muted", text: "Track each batch: received, given to a teacher, returned, acknowledged. Counts are checked at every step; changes are audited." }), B.bar(), h("div", { class: "card" }, field("Class", csel, "sc_c")), box, area);
    async function draw() { area.replaceChildren(); if (!B.esel.value || !csel.value) { area.append(msg("info", "Choose an evaluation and class.")); return; }
      const r = await ctx.call("scripts.list", { evaluationId: B.esel.value, classId: csel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; }
      const step = async (row, st, extra) => { const x = await ctx.call("scripts.save", Object.assign({ evaluationId: B.esel.value, classId: row.classId, subjectId: row.subjectId, step: st }, extra)); if (x.ok) { await draw(); say("ok", "Saved."); } else say("err", x.error.message); };
      const ask = (q) => { const v = prompt(q); return v === null ? null : v; };
      area.append(h("div", { class: "card" }, table(["Subject", "Expected", "Received", "With teacher", "Returned", "Status", "Notes", "Action"], r.data.rows.map(w => { const acts = [];
        if (w.state === "NOT_RECEIVED" || w.state === "RECEIVED") acts.push(h("button", { class: "secondary", text: "Receive", "aria-label": "Receive scripts " + w.subject, onclick: () => { const n = ask("Number of scripts received (expected " + w.expected + ")"); if (n !== null) step(w, "RECEIVE", { count: n }); } }));
        if (w.state === "RECEIVED" || w.state === "WITH_TEACHER") acts.push(h("button", { class: "secondary", text: "Give to teacher", "aria-label": "Give scripts to teacher " + w.subject, onclick: () => { const t = ask("Teacher name"); if (t !== null) step(w, "DISTRIBUTE", { teacher: t }); } }));
        if (w.state === "WITH_TEACHER" || w.state === "RETURNED") acts.push(h("button", { class: "secondary", text: "Record return", "aria-label": "Record returned scripts " + w.subject, onclick: () => { const n = ask("Number of scripts returned"); if (n !== null) step(w, "RETURN", { count: n }); } }));
        if (w.state === "RETURNED") acts.push(h("button", { class: "secondary", text: "Acknowledge", "aria-label": "Acknowledge scripts " + w.subject, onclick: () => step(w, "ACKNOWLEDGE", {}) }));
        if (w.state !== "NOT_RECEIVED") acts.push(h("button", { class: "danger", text: "Reset", "aria-label": "Reset scripts " + w.subject, onclick: () => { if (!confirm("Reset this batch?")) return; const why = ask("Reason (at least 5 characters)"); if (why !== null) step(w, "RESET", { reason: why }); } }));
        return h("tr", {}, td(w.subject), td(w.expected), td(w.received), td(w.distributedTo), td(w.returned), td(STATE[w.state]), td(w.warnings.join(" ")), h("td", {}, acts)); }), "scTable"), h("div", { class: "actions" }, pdfBtn(ctx, box, "Download register (PDF)", "scripts.pdf", () => ({ evaluationId: B.esel.value, classId: csel.value })))));
    }
    const loadAll = async () => { await B.load(); csel.replaceChildren(...B.classes.map(c => h("option", { value: c.id, text: c.name }))); draw(); };
    B.ysel.addEventListener("change", loadAll); B.esel.addEventListener("change", draw); csel.addEventListener("change", draw); await loadAll();
  }

  async function teachers(ctx) {
    const B = await ctxBase(ctx, "tc"); if (!B) return; const box = h("div", { "aria-live": "polite" }), area = h("div"), say = (c, t) => box.replaceChildren(msg(c, t));
    ctx.root.append(h("h1", { text: "Teacher Tracker" }), h("p", { class: "muted", text: "Assign teachers to class-subjects and see how far their marks entry has got. Progress comes from the marks actually saved." }), B.bar(), box, area);
    async function draw() { area.replaceChildren(); if (!B.esel.value) { area.append(msg("info", "No evaluations in this year.")); return; }
      const r = await ctx.call("teachers.list", { evaluationId: B.esel.value }); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      const nm = h("input", { maxlength: 80 }), cs = select(B.classes.map(c => [c.id, c.name]), ""), sub = select([], ""), fillSub = () => { const c = B.classes.find(x => x.id === cs.value); sub.replaceChildren(...((c && c.subjects) || []).map(x => h("option", { value: x.subjectId, text: x.name }))); }; cs.addEventListener("change", fillSub); fillSub();
      const other = select(B.esel.options.length ? Array.from(B.esel.options).map(o => [o.value, o.textContent]) : [], "");
      area.append(h("div", { class: "card" }, h("h2", { text: "Assign a teacher" }), h("div", { class: "actions" }, field("Teacher name", nm, "tc_n"), field("Class", cs, "tc_c"), field("Subject", sub, "tc_s"), h("button", { id: "tcAdd", text: "Assign", onclick: async () => { const x = await ctx.call("teachers.save", { evaluationId: B.esel.value, classId: cs.value, subjectId: sub.value, teacherName: nm.value }); if (x.ok) { await draw(); say("ok", "Assigned."); } else say("err", x.error.message); } }))),
        h("div", { class: "card" }, h("h2", { text: "Progress" }), d.deadline.date ? h("p", { class: "muted", text: "Marks deadline: " + d.deadline.date + (d.deadline.passed ? " (passed)" : "") }) : null,
          d.teachers.length ? d.teachers.map(t => h("div", {}, h("h3", { text: t.teacher + " — " + (t.completionPct === null ? "n/a" : t.completionPct + "%") + (t.overdue ? " — " + t.overdue + " overdue" : "") }),
            table(["Class", "Subject", "Marks entered", "Progress", "Submitted", "Scripts", ""], t.assignments.map(a => h("tr", { class: a.overdue ? "tie" : "" }, td(a.className), td(a.subject), td(a.complete + " / " + a.expected), td(a.completionPct === null ? "—" : a.completionPct + "%"), td(a.submission === "SUBMITTED" ? "Submitted" : a.overdue ? "OVERDUE" : "Pending"), td(STATE[a.scripts]),
              h("td", {}, h("button", { class: "danger", text: "Remove", "aria-label": "Remove " + t.teacher + " from " + a.subject + " class " + a.className, onclick: async () => { if (!confirm("Remove this assignment?")) return; const x = await ctx.call("teachers.delete", { id: a.assignmentId }); if (x.ok) draw(); else say("err", x.error.message); } })))), "tcTable"))) : h("p", { class: "muted", text: "No teachers assigned yet." }),
          h("div", { class: "actions" }, pdfBtn(ctx, box, "Download tracker (PDF)", "teachers.pdf", () => ({ evaluationId: B.esel.value })), field("Copy assignments to", other, "tc_o"), h("button", { class: "secondary", text: "Copy", onclick: async () => { const x = await ctx.call("teachers.copy", { fromEvaluationId: B.esel.value, toEvaluationId: other.value }); if (x.ok) say("ok", x.data.copied + " assignments copied."); else say("err", x.error.message); } }))),
        d.unassigned.length ? h("div", { class: "card" }, h("h3", { text: "Subjects without a teacher (" + d.unassigned.length + ")" }), h("p", { class: "muted", text: d.unassigned.slice(0, 40).map(u => "Class " + u.className + " " + u.subject).join("; ") + (d.unassigned.length > 40 ? "…" : "") })) : msg("ok", "Every class-subject has a teacher."));
    }
    B.ysel.addEventListener("change", async () => { await B.load(); draw(); }); B.esel.addEventListener("change", draw); await B.load(); draw();
  }
  window.PAGES.exams = exams; window.PAGES.scripts = scripts; window.PAGES.teachers = teachers;
})();
