// Admin pages for stages 4–6. All data comes from allowlisted server actions; the server re-validates everything.
window.PAGES = (function () {
  const { h, msg, field, select, reauth } = window.UI;

  function status(box, r, okText) { box.replaceChildren(r.ok ? msg("ok", okText || "Saved.") : msg("err", r.error.message)); }
  function tabs(items, render, target) {
    const bar = h("div", { class: "tabs", role: "tablist" }), body = h("div");
    items.forEach(([k, label], i) => {
      const b = h("button", { role: "tab", text: label, "aria-selected": i === 0 ? "true" : "false", onclick: () => { [...bar.children].forEach(c => c.setAttribute("aria-selected", "false")); b.setAttribute("aria-selected", "true"); render(k, body); } });
      bar.append(b);
    });
    target.append(bar, body); render(items[0][0], body);
  }

  /* ================= SETTINGS ================= */
  async function settings(ctx) {
    const r = await ctx.call("settings.get"); if (!r.ok) { ctx.root.append(msg("err", r.error.message)); return; }
    const S = r.data.settings, D = r.data.defaults;
    const save = (key, value, box) => ctx.call("settings.save", { key, value }).then(res => { status(box, res, "Setting saved."); if (res.ok) S[key] = res.data.value; return res; });
    tabs([["school", "School Profile"], ["grades", "Grades"], ["ranking", "Ranking"], ["results", "Results"], ["attendance", "Attendance"], ["pdf", "PDF & Print"], ["backup", "Backup"], ["appearance", "Appearance"], ["security", "Security"]], (k, body) => {
      body.replaceChildren(); const box = h("div", { "aria-live": "polite" });
      if (k === "school") return schoolTab(ctx, body);
      const card = h("div", { class: "card" }); body.append(card);
      if (k === "grades") {
        const tb = h("tbody");
        const row = b => { const tr = h("tr", {}, h("td", {}, h("input", { value: b.grade, "aria-label": "Grade", maxlength: 6 })), h("td", {}, h("input", { type: "number", value: b.min, "aria-label": "Minimum %" })),
          h("td", {}, h("input", { type: "number", value: b.max, "aria-label": "Maximum %" })), h("td", {}, h("button", { class: "danger small", text: "Remove", onclick: () => tr.remove() }))); return tr; };
        const fill = bands => { tb.replaceChildren(...bands.map(row)); };
        fill(S.gradeBands);
        card.append(h("h2", { text: "Grade bands" }), h("p", { class: "muted", text: "Percentages are whole numbers. Bands must start at 0, end at 100, with no gaps or overlaps. A percentage such as 89.9 falls in the band containing 89." }),
          h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Grade", "From %", "To %", ""].map(x => h("th", { text: x })))), tb)),
          h("div", { class: "actions" }, h("button", { class: "secondary", text: "Add band", onclick: () => tb.append(row({ grade: "", min: "", max: "" })) }),
            h("button", { class: "secondary", text: "Reset to defaults", onclick: () => fill(D.gradeBands) }),
            h("button", { text: "Save grades", onclick: () => save("gradeBands", [...tb.rows].map(tr => { const i = tr.querySelectorAll("input"); return { grade: i[0].value, min: i[1].value === "" ? "" : Number(i[1].value), max: i[2].value === "" ? "" : Number(i[2].value) }; }), box).then(res => { if (res.ok) fill(res.data.value); }) })), box);
      } else if (k === "ranking") {
        const sel = select([["CLASS", "Whole class (default)"], ["SECTION", "Class + section"]], S.rankingScope); sel.id = "rk";
        card.append(h("h2", { text: "Ranking scope" }), field("Compare students within", sel, "rk"), h("p", { class: "muted", text: "Highest total is rank 1. Ties are flagged for your review; they are never broken silently." }),
          h("p", {}, h("button", { text: "Save", onclick: () => save("rankingScope", sel.value, box) })), box);
        const pub = h("input", { type: "checkbox", checked: S.meritListPublic === true, id: "mlp", style: "width:auto;min-height:0" }), box2 = h("div", { "aria-live": "polite" });
        card.append(h("h3", { text: "Public merit list" }), h("p", { class: "muted", text: "Merit lists are private by default. When on, the public result page and public PDF also show the student's rank." }),
          h("label", { for: "mlp" }, pub, " Allow merit lists to be shown publicly"), h("p", {}, h("button", { text: "Save", onclick: () => save("meritListPublic", pub.checked, box2) })), box2);
        const par = h("input", { type: "checkbox", checked: S.publicShowParents === true, id: "psp", style: "width:auto;min-height:0" }), box3 = h("div", { "aria-live": "polite" });
        card.append(h("h3", { text: "Parent names on public results" }), h("p", { class: "muted", text: "Off by default: the public result page and the downloadable public PDF do not show father's or mother's name. Administrator PDFs and records are not affected." }),
          h("label", { for: "psp" }, par, " Show parent names on the public result page"), h("p", {}, h("button", { text: "Save", onclick: () => save("publicShowParents", par.checked, box3) })), box3);
      } else if (k === "results") {
        const R = S.resultRules || { passMarkPercent: null, subjectPassPercent: null };
        const po = h("input", { type: "number", min: 1, max: 100, value: R.passMarkPercent == null ? "" : R.passMarkPercent, placeholder: "none" }), ps = h("input", { type: "number", min: 1, max: 100, value: R.subjectPassPercent == null ? "" : R.subjectPassPercent, placeholder: "none" });
        card.append(h("h2", { text: "Pass / fail rule" }), h("p", { class: "muted", text: "Leave both empty if the school does not use a pass mark here: results then show COMPLETE (all marks present) or INCOMPLETE. If you set a percentage, results show PASS or FAIL. Students with missing marks are always INCOMPLETE — missing marks are never counted as zero." }),
          field("Overall pass percentage", po, "rr1"), field("Minimum percentage in every subject", ps, "rr2"),
          h("p", {}, h("button", { text: "Save", onclick: () => save("resultRules", { passMarkPercent: po.value === "" ? null : po.value, subjectPassPercent: ps.value === "" ? null : ps.value }, box) })), box);
      } else if (k === "attendance") {
        const tb = h("tbody");
        const row = s => { const tr = h("tr", {}, h("td", {}, h("input", { value: s.code, maxlength: 3, "aria-label": "Code" })), h("td", {}, h("input", { value: s.label, maxlength: 20, "aria-label": "Label" })),
          h("td", {}, h("input", { type: "checkbox", checked: s.inNumerator, "aria-label": "Counts as present", style: "width:auto;min-height:0" })), h("td", {}, h("input", { type: "checkbox", checked: s.inDenominator, "aria-label": "Counts in total days", style: "width:auto;min-height:0" })),
          h("td", {}, h("button", { class: "danger small", text: "Remove", onclick: () => tr.remove() }))); return tr; };
        S.attendanceConfig.statuses.forEach(s => tb.append(row(s)));
        const thr = h("input", { type: "number", value: S.attendanceConfig.warnThresholdPct, min: 0, max: 100 }), mn = h("input", { type: "number", value: S.attendanceConfig.minRecordedDays, min: 1, max: 365 });
        card.append(h("h2", { text: "Attendance rules" }),
          h("p", { class: "muted", text: "Attendance % = days counted as present ÷ days counted in total days. A day nobody has recorded is never counted as an absence. A status that counts as present must also count in total days." }),
          h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Code", "Label", "Counts as present", "Counts in total days", ""].map(x => h("th", { text: x })))), tb)),
          h("p", {}, h("button", { class: "secondary", text: "Add status", onclick: () => tb.append(row({ code: "", label: "", inNumerator: false, inDenominator: true })) })),
          h("div", { class: "row" }, field("Review threshold (%) — students below this are listed for staff review", thr, "thr"), field("Minimum recorded days before percentages are compared", mn, "mn")), box,
          h("p", {}, h("button", { text: "Save attendance rules", onclick: () => save("attendanceConfig", { statuses: [...tb.rows].map(tr => { const i = tr.querySelectorAll("input"); return { code: i[0].value, label: i[1].value, inNumerator: i[2].checked, inDenominator: i[3].checked }; }),
            warnThresholdPct: thr.value === "" ? "" : Number(thr.value), minRecordedDays: mn.value === "" ? "" : Number(mn.value) }, box) })));
      } else if (k === "pdf") {
        const o = select([["landscape", "Landscape"], ["portrait", "Portrait"]], S.pdfSettings.defaultOrientation), f = h("input", { value: S.pdfSettings.footerText, maxlength: 150 });
        card.append(h("h2", { text: "PDF & print" }), field("Default orientation for registers", o, "po"), field("Footer text (optional)", f, "pf"),
          h("p", { class: "muted", text: "Printed documents are always black on white. The school name, address, logo, signature and stamp come from the School Profile." }),
          h("p", {}, h("button", { text: "Save", onclick: () => save("pdfSettings", { defaultOrientation: o.value, footerText: f.value }, box) })), box);
      } else if (k === "backup") {
        const a = h("input", { type: "checkbox", checked: S.backupSettings.autoBackup, style: "width:auto;min-height:0" }), e = h("input", { type: "number", value: S.backupSettings.everyDays, min: 1, max: 30 }), kp = h("input", { type: "number", value: S.backupSettings.keep, min: 1, max: 60 });
        card.append(h("h2", { text: "Backup preferences" }), h("label", {}, a, " Run automatic backups"), field("Every (days)", e, "be"), field("Backups to keep", kp, "bk"),
          h("p", { class: "msg info", text: "Automatic backups need the schedule to be switched on in Backup & Restore. Backups kept in Google Drive are not encrypted." }),
          h("p", {}, h("button", { text: "Save", onclick: () => save("backupSettings", { autoBackup: a.checked, everyDays: e.value === "" ? "" : Number(e.value), keep: kp.value === "" ? "" : Number(kp.value) }, box) })), box);
      } else if (k === "appearance") {
        const t = select([["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]], S.appearance.theme);
        card.append(h("h2", { text: "Appearance" }), field("Theme for this admin console", t, "th"), h("p", { class: "muted", text: "Printed documents stay white with black text regardless of theme." }),
          h("p", {}, h("button", { text: "Save", onclick: () => save("appearance", { theme: t.value }, box).then(res => { if (res.ok) ctx.applyTheme(t.value); }) })), box);
      } else if (k === "security") {
        card.append(h("h2", { text: "Security (fixed in the server code)" }), h("ul", {}, [
          "Sign-in needs your Google account, your password and the secret key.", "Sessions last at most 6 hours and end on sign-out.",
          "5 wrong attempts lock sign-in for 15 minutes.", "Passwords: at least 10 characters with upper-case, lower-case and a digit.",
          "Password confirmation is required before activating a year or other sensitive actions.", "To rotate the secret key, change ADMIN_SECRET_KEY in the Apps Script project properties."].map(x => h("li", { text: x }))));
        const out = h("div", { "aria-live": "polite" }), rv = h("pre", { class: "muted", style: "white-space:pre-wrap" });
        card.append(h("h3", { text: "Sign out everywhere" }), h("p", { class: "muted", text: "Ends every sign-in of this administrator on every device, including this one." }),
          h("p", {}, h("button", { class: "secondary", text: "Sign out on all devices", onclick: async () => { const r = await ctx.call("auth.logoutAll", {}); if (r.ok) location.reload(); else status(out, r, ""); } })), out,
          h("h3", { text: "Drive sharing review" }), h("p", { class: "muted", text: "Read-only check of who can open the spreadsheet, the backup folder, the PDF folder and every file in them. It never changes any permission." }),
          h("p", {}, h("button", { class: "secondary", text: "Run Drive sharing review", onclick: async () => { const r = await ctx.call("security.review", {}); status(out, r, r.ok ? (r.data.problems.length ? r.data.problems.length + " problem(s) found." : "No sharing problems found.") : ""); rv.textContent = r.ok ? r.data.lines.join("\n") : ""; } })), rv);
      }
    }, ctx.root);
  }

  async function schoolTab(ctx, body) {
    const r = await ctx.call("school.get"); if (!r.ok) { body.append(msg("err", r.error.message)); return; }
    const P = r.data.profile, A = r.data.assets, box = h("div", { "aria-live": "polite" });
    const F = [["schoolName", "Official school name", 150], ["address", "Full address", 250], ["district", "District", 60], ["state", "State", 60], ["pinCode", "PIN code", 6],
      ["phone", "Contact number", 20], ["email", "Email", 120], ["website", "Website (https://…)", 200], ["schoolCode", "School identification / code", 30], ["headName", "Headmaster / principal name", 100]];
    const inputs = {}; const form = h("div", { class: "card" }, h("h2", { text: "School profile" }));
    F.forEach(([k, l, m]) => { inputs[k] = h("input", { value: P[k] || "", maxlength: m }); form.append(field(l, inputs[k], "sp_" + k)); });
    form.append(h("p", {}, h("button", { text: "Save profile", onclick: async () => { const d = {}; F.forEach(([k]) => d[k] = inputs[k].value); status(box, await ctx.call("school.save", d), "School profile saved."); } })), box);
    body.append(form);
    const assets = h("div", { class: "card" }, h("h2", { text: "Official images" }), h("p", { class: "muted", text: "PNG or JPEG, up to 400 KB. Used on result cards and printed registers. Save the profile before uploading." }));
    [["logo", "School logo"], ["signature", "Signature"], ["stamp", "Official stamp"]].forEach(([kind, label]) => {
      const holder = h("div"), show = url => { holder.replaceChildren(url ? h("img", { class: "assetimg", src: url, alt: label + " preview" }) : h("p", { class: "muted", text: "None uploaded." })); };
      show(A[kind]);
      const file = h("input", { type: "file", accept: "image/png,image/jpeg", id: "up_" + kind });
      file.addEventListener("change", () => { const f = file.files[0]; if (!f) return; if (f.size > 400 * 1024) { box.replaceChildren(msg("err", label + " is larger than 400 KB.")); return; }
        const rd = new FileReader(); rd.onload = async () => { const res = await ctx.call("school.uploadAsset", { kind, base64: String(rd.result).split(",")[1] }); if (res.ok) { show(res.data.dataUrl); box.replaceChildren(msg("ok", label + " uploaded.")); } else box.replaceChildren(msg("err", res.error.message)); file.value = ""; }; rd.readAsDataURL(f); });
      assets.append(h("div", { style: "margin-bottom:14px" }, h("label", { for: "up_" + kind, text: label }), holder, file,
        h("button", { class: "danger small", style: "margin-top:6px", text: "Remove", onclick: async () => { const res = await ctx.call("school.removeAsset", { kind }); if (res.ok) { show(null); box.replaceChildren(msg("ok", label + " removed.")); } else box.replaceChildren(msg("err", res.error.message)); } })));
    });
    body.append(assets);
  }

  /* ================= ACADEMIC YEAR ================= */
  async function year(ctx) {
    const box = h("div", { "aria-live": "polite" }), list = h("div");
    const reload = async () => {
      const r = await ctx.call("ay.list"); if (!r.ok) { list.replaceChildren(msg("err", r.error.message)); return; }
      if (!r.data.years.length) { list.replaceChildren(h("p", { class: "muted", text: "No academic year yet. Create the first one below; it becomes the active year." })); return; }
      const tb = h("tbody");
      r.data.years.forEach(y => {
        const act = (label, fn, cls) => h("button", { class: (cls || "secondary") + " small", text: label, onclick: async () => { if (!await fn()) return; box.replaceChildren(); reload(); } });
        const call = (a, extra) => async () => { const res = await ctx.call(a, { id: y.id }); if (!res.ok) { box.replaceChildren(msg("err", res.error.message)); return false; } box.replaceChildren(msg("ok", extra)); return true; };
        const sens = (a, extra, confirmText) => async () => { if (!confirm(confirmText)) return false; if (!await reauth(ctx.api, ctx.session)) return false; return call(a, extra)(); };
        tb.append(h("tr", {}, h("td", { text: y.label }), h("td", { text: y.startDate + " → " + y.endDate }),
          h("td", {}, y.isActive ? h("span", { class: "pill ok", text: "Active" }) : h("span", { class: "pill", text: y.status === "OPEN" ? "Open" : "Archived" })), h("td", { text: String(y.classCount) }),
          h("td", {}, h("div", { class: "actions" }, y.status === "OPEN" && !y.isActive ? act("Make active", sens("ay.setActive", "Year activated.", "Make " + y.label + " the active academic year?")) : null,
            y.status === "OPEN" && !y.isActive ? act("Archive", sens("ay.archive", "Year archived. All its records are kept.", "Archive " + y.label + "? Its students, marks and results stay stored and viewable."), "danger") : null,
            y.status === "ARCHIVED" ? act("Restore", call("ay.restore", "Year restored.")) : null,
            y.status === "OPEN" ? act("Edit", async () => { const label = prompt("Label", y.label); if (label === null) return false; const s = prompt("Start date (YYYY-MM-DD)", y.startDate); if (s === null) return false; const e = prompt("End date (YYYY-MM-DD)", y.endDate); if (e === null) return false;
              const res = await ctx.call("ay.update", { id: y.id, label, startDate: s, endDate: e }); box.replaceChildren(res.ok ? msg("ok", "Year updated.") : msg("err", res.error.message)); return res.ok; }) : null))));
      });
      list.replaceChildren(h("div", { class: "tbl" }, h("table", {}, h("caption", { class: "muted", text: "Academic years" }), h("thead", {}, h("tr", {}, ["Year", "Dates", "Status", "Classes", "Actions"].map(x => h("th", { text: x })))), tb)));
    };
    const label = h("input", { placeholder: "2026-27", maxlength: 20 }), s = h("input", { type: "date" }), e = h("input", { type: "date" });
    const add = h("div", { class: "card" }, h("h2", { text: "New academic year" }), h("div", { class: "row" }, field("Label", label, "yl"), field("Starts", s, "ys"), field("Ends", e, "ye")),
      h("p", { class: "muted", text: "Each year automatically gets the three standard summative evaluations. Classes are set up in Classes & Subjects." }),
      h("p", {}, h("button", { text: "Create year", onclick: async () => { const r = await ctx.call("ay.create", { label: label.value, startDate: s.value, endDate: e.value }); if (r.ok) { box.replaceChildren(msg("ok", r.data.activated ? "Year created and set active." : "Year created.")); label.value = s.value = e.value = ""; reload(); } else box.replaceChildren(msg("err", r.error.message)); } })));
    ctx.root.append(h("div", { class: "card" }, h("h2", { text: "Academic years" }), list), add, box); reload();
  }

  /* ================= CLASSES & SUBJECTS ================= */
  async function classes(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    if (!yr.data.years.length) { ctx.root.append(h("div", { class: "card" }, h("p", { text: "Create an academic year first (Academic Year page)." }))); return; }
    const years = yr.data.years, sel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : y.status === "ARCHIVED" ? " (archived)" : "")]), (years.find(y => y.isActive) || years[0]).id);
    sel.id = "cy"; const box = h("div", { "aria-live": "polite" }), area = h("div"), subjectsBox = h("div");
    let subjects = [];
    const ok = (r, t) => { box.replaceChildren(r.ok ? msg("ok", t) : msg("err", r.error.message)); return r.ok; };
    const load = async () => {
      const [r, s] = await Promise.all([ctx.call("classes.list", { academicYearId: sel.value }), ctx.call("subjects.list")]);
      if (!r.ok) { area.replaceChildren(msg("err", r.error.message)); return; } subjects = s.ok ? s.data.subjects : [];
      const readOnly = r.data.academicYear.status !== "OPEN", cl = r.data.classes; area.replaceChildren();
      if (readOnly) area.append(msg("info", "This year is archived. Structure is read-only."));
      if (!cl.length && !readOnly) {
        area.append(h("div", { class: "card" }, h("h2", { text: "No classes in this year" }), h("p", { class: "muted", text: "Load the standard classes 5–9 with their default subjects and Section A, or copy another year's structure. Everything stays editable." }),
          h("div", { class: "actions" }, h("button", { text: "Load default classes 5–9", onclick: async () => { if (ok(await ctx.call("classes.seedDefaults", { academicYearId: sel.value }), "Default classes and subjects loaded.")) load(); } }),
            ...years.filter(y => y.id !== sel.value && y.classCount > 0).map(y => h("button", { class: "secondary", text: "Copy from " + y.label, onclick: async () => { if (ok(await ctx.call("classes.copyFromYear", { fromYearId: y.id, toYearId: sel.value }), "Structure copied from " + y.label + ".")) load(); } })))));
      }
      cl.forEach(c => area.append(classCard(c, readOnly)));
      if (!readOnly) { const nm = h("input", { placeholder: "e.g. 10", maxlength: 20, "aria-label": "New class name" }); area.append(h("div", { class: "card" }, h("h3", { text: "Add a class" }), h("div", { class: "actions" }, nm, h("button", { text: "Add class", onclick: async () => { if (ok(await ctx.call("classes.add", { academicYearId: sel.value, name: nm.value }), "Class added.")) load(); } })))); }
      renderSubjects(readOnly);
    };
    function classCard(c, ro) {
      const secs = h("div", { class: "actions" }, ...c.sections.map(s => h("span", { class: "pill" }, "Section " + s.name + " ",
        ro ? null : [h("button", { class: "secondary small", text: "Rename", "aria-label": "Rename section " + s.name, onclick: async () => { const n = prompt("Section name", s.name); if (n && ok(await ctx.call("sections.update", { id: s.id, name: n }), "Section renamed.")) load(); } }),
          h("button", { class: "danger small", text: "Archive", "aria-label": "Archive section " + s.name, onclick: async () => { if (confirm("Archive section " + s.name + "?") && ok(await ctx.call("sections.setStatus", { id: s.id, status: "ARCHIVED" }), "Section archived.")) load(); } })])));
      const body = h("tbody");
      c.subjects.forEach(a => body.append(h("tr", {}, h("td", { text: String(a.sortOrder) }), h("td", { text: a.name }),
        h("td", {}, ro ? compLabel(a.componentType) : (() => { const cs = select([["THEORY", "Theory"], ["PRACTICAL", "Practical"], ["THEORY_PRACTICAL", "Theory + Practical"]], a.componentType); cs.setAttribute("aria-label", "Components for " + a.name);
          cs.addEventListener("change", async () => { ok(await ctx.call("classSubjects.update", { assignmentId: a.assignmentId, componentType: cs.value }), a.name + " updated."); }); return cs; })()),
        h("td", {}, ro ? null : h("button", { class: "danger small", text: "Remove", "aria-label": "Remove " + a.name, onclick: async () => { if (ok(await ctx.call("classSubjects.setStatus", { assignmentId: a.assignmentId, status: "ARCHIVED" }), a.name + " removed from class.")) load(); } })))));
      const avail = subjects.filter(s => s.status === "ACTIVE" && !c.subjects.some(x => x.subjectId === s.id));
      const add = ro || !avail.length ? null : (() => { const ss = select(avail.map(s => [s.id, s.name])), cs = select([["THEORY", "Theory"], ["PRACTICAL", "Practical"], ["THEORY_PRACTICAL", "Theory + Practical"]]); ss.setAttribute("aria-label", "Subject to add"); cs.setAttribute("aria-label", "Components");
        return h("div", { class: "actions" }, ss, cs, h("button", { class: "secondary", text: "Assign subject", onclick: async () => { if (ok(await ctx.call("classSubjects.assign", { classId: c.id, subjectId: ss.value, componentType: cs.value }), "Subject assigned.")) load(); } })); })();
      return h("div", { class: "card" }, h("div", { style: "display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap" }, h("h2", { text: "Class " + c.name }),
        ro ? null : h("div", { class: "actions" }, h("button", { class: "secondary small", text: "Rename", onclick: async () => { const n = prompt("Class name", c.name); if (n && ok(await ctx.call("classes.update", { id: c.id, name: n }), "Class renamed.")) load(); } }),
          h("button", { class: "danger small", text: "Archive class", onclick: async () => { if (confirm("Archive Class " + c.name + "?") && ok(await ctx.call("classes.setStatus", { id: c.id, status: "ARCHIVED" }), "Class archived.")) load(); } }))),
        h("h3", { text: "Sections" }), secs, ro ? null : sectionAdd(c),
        h("h3", { text: "Subjects" }), c.subjects.length ? h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["#", "Subject", "Marks components", ""].map(x => h("th", { text: x })))), body)) : h("p", { class: "muted", text: "No subjects assigned." }), add);
    }
    const compLabel = v => ({ THEORY: "Theory", PRACTICAL: "Practical", THEORY_PRACTICAL: "Theory + Practical" }[v]);
    function sectionAdd(c) { const n = h("input", { placeholder: "e.g. B", maxlength: 10, "aria-label": "New section name for class " + c.name, style: "max-width:160px" });
      return h("div", { class: "actions" }, n, h("button", { class: "secondary small", text: "Add section", onclick: async () => { if (ok(await ctx.call("sections.add", { classId: c.id, name: n.value }), "Section added.")) load(); } })); }
    function renderSubjects(ro) {
      const nm = h("input", { placeholder: "New subject name", maxlength: 60, "aria-label": "New subject name" }), tb = h("tbody");
      subjects.forEach(s => tb.append(h("tr", {}, h("td", { text: s.name }), h("td", { text: s.status === "ACTIVE" ? "Active" : "Archived" }), h("td", {}, h("div", { class: "actions" },
        h("button", { class: "secondary small", text: "Rename", onclick: async () => { const n = prompt("Subject name", s.name); if (n && ok(await ctx.call("subjects.update", { id: s.id, name: n }), "Subject renamed.")) load(); } }),
        h("button", { class: s.status === "ACTIVE" ? "danger small" : "secondary small", text: s.status === "ACTIVE" ? "Archive" : "Restore", onclick: async () => { if (ok(await ctx.call("subjects.setStatus", { id: s.id, status: s.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE" }), "Subject updated.")) load(); } }))))));
      area.append(h("div", { class: "card" }, h("h2", { text: "Subject list (all classes)" }), h("p", { class: "muted", text: "A subject can only be archived once it is removed from every class." }),
        h("div", { class: "tbl" }, h("table", {}, h("thead", {}, h("tr", {}, ["Subject", "Status", ""].map(x => h("th", { text: x })))), tb)),
        h("div", { class: "actions" }, nm, h("button", { text: "Add subject", onclick: async () => { if (ok(await ctx.call("subjects.add", { name: nm.value }), "Subject added.")) load(); } }))));
    }
    sel.addEventListener("change", () => { box.replaceChildren(); load(); });
    ctx.root.append(h("div", { class: "card" }, field("Academic year", sel, "cy")), box, area); load();
  }

  return { settings, year, classes };
})();
