// Students page (stages 7–8): list/edit, Excel import/export, custom field definitions. All rules are enforced server-side.
(function () {
  const { h, msg, field, select, reauth } = window.UI;
  const b64ToBlob = (b64, type) => { const bin = atob(b64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type }); };
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  function download(b64, name) { const u = URL.createObjectURL(b64ToBlob(b64, XLSX)), a = h("a", { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
  const readB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(f); });

  async function students(ctx) {
    const yr = await ctx.call("ay.list"); if (!yr.ok) { ctx.root.append(msg("err", yr.error.message)); return; }
    const years = yr.data.years || yr.data.rows || yr.data;
    if (!years.length) { ctx.root.append(msg("info", "Create an academic year first (Academic Year page).")); return; }
    const ysel = select(years.map(y => [y.id, y.label + (y.isActive ? " (active)" : "")]), (years.find(y => y.isActive) || years[0]).id); ysel.id = "sy";
    const body = h("div"), bar = h("div", { class: "tabs", role: "tablist" });
    const tabsDef = [["list", "Students"], ["io", "Import / Export"], ["fields", "Custom fields"]];
    const show = k => { [...bar.children].forEach((c, i) => c.setAttribute("aria-selected", String(tabsDef[i][0] === k))); body.replaceChildren(); ({ list: listTab, io: ioTab, fields: fieldsTab })[k](body); };
    tabsDef.forEach(([k, l]) => bar.append(h("button", { role: "tab", text: l, onclick: () => show(k) })));
    ctx.root.append(h("div", { class: "card" }, field("Academic year", ysel, "sy")), bar, body);
    ysel.addEventListener("change", () => show(tabsDef.find((t, i) => bar.children[i].getAttribute("aria-selected") === "true")[0]));
    const loadClasses = async () => { const r = await ctx.call("classes.list", { academicYearId: ysel.value }); return r.ok ? r.data.classes : []; };
    const isArchivedYear = () => (years.find(y => y.id === ysel.value) || {}).status === "ARCHIVED";

    /* ---- list ---- */
    async function listTab(root) {
      const classes = await loadClasses(), st = { page: 1 };
      const csel = select([["", "All classes"]].concat(classes.map(c => [c.id, "Class " + c.name])), ""), ssel = select([["ACTIVE", "Active"], ["ARCHIVED", "Archived"], ["", "All"]], "ACTIVE");
      const q = h("input", { type: "search", placeholder: "Search name or Student ID", "aria-label": "Search" }), out = h("div"), box = h("div", { "aria-live": "polite" });
      const go = async () => {
        const r = await ctx.call("students.list", { academicYearId: ysel.value, classId: csel.value || undefined, status: ssel.value || undefined, search: q.value, page: st.page, pageSize: 50 });
        if (!r.ok) { out.replaceChildren(msg("err", r.error.message)); return; }
        const d = r.data, pages = Math.max(1, Math.ceil(d.total / 50));
        const tb = h("tbody", {}, d.rows.map(s => h("tr", {}, h("td", { text: s.studentId }), h("td", { text: s.fullName }), h("td", { text: "Class " + s.className + " " + s.sectionName }), h("td", { text: s.rollNo }), h("td", { text: s.status }),
          h("td", {}, h("button", { class: "small", text: "Open", onclick: () => detail(s.recordId) })))));
        out.replaceChildren(h("p", { class: "muted", text: d.total + " student(s)" }), h("div", { style: "overflow-x:auto" }, h("table", {}, h("thead", {}, h("tr", {}, ["Student ID", "Name", "Class", "Roll", "Status", ""].map(t => h("th", { text: t })))), tb)),
          h("div", { class: "actions" }, h("button", { class: "secondary", text: "Previous", disabled: st.page <= 1, onclick: () => { st.page--; go(); } }), h("span", { text: " Page " + st.page + " of " + pages + " " }), h("button", { class: "secondary", text: "Next", disabled: st.page >= pages, onclick: () => { st.page++; go(); } })));
      };
      [csel, ssel].forEach(x => x.addEventListener("change", () => { st.page = 1; go(); })); q.addEventListener("input", () => { st.page = 1; clearTimeout(q._t); q._t = setTimeout(go, 300); });
      root.append(h("div", { class: "card" }, h("div", { class: "actions" }, csel, ssel, q, h("button", { text: "Add student", disabled: isArchivedYear(), onclick: () => form(null) }))), box, out); go();

      async function form(rec) {
        let s = {}, defs = [];
        if (rec) { const r = await ctx.call("students.get", { recordId: rec }); if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; } s = r.data.student; defs = r.data.customFields || []; }
        else { const st2 = await ctx.call("settings.get"); defs = st2.ok ? st2.data.settings.studentCustomFields : []; s = { custom: {} }; }
        const cl = classes, I = (v, t) => h("input", { value: v == null ? "" : v, type: t || "text" });
        const f = { studentId: I(s.studentId), fullName: I(s.fullName), rollNo: I(s.rollNo), dob: I(s.dob, "date"), fatherName: I(s.fatherName), motherName: I(s.motherName), address: I(s.address), contact: I(s.contact) };
        if (rec) f.studentId.disabled = true;
        const cs = select(cl.map(c => [c.id, "Class " + c.name]), s.classId || (cl[0] || {}).id), ss = select([], "");
        const fillSec = () => { const c = cl.find(x => x.id === cs.value); ss.replaceChildren(...((c && c.sections) || []).map(x => h("option", { value: x.id, text: x.name || x.sectionName, selected: x.id === s.sectionId }))); };
        cs.addEventListener("change", fillSec); fillSec();
        const cf = {}; const cfRows = defs.map(d => { const v = (s.custom || {})[d.key]; cf[d.key] = d.type === "choice" ? select([["", "—"]].concat(d.options.map(o => [o, o])), v || "") : I(v, d.type === "date" ? "date" : d.type === "number" ? "number" : d.type === "email" ? "email" : "text"); return field(d.label, cf[d.key], "cf_" + d.key); });
        const err = h("div", { "aria-live": "polite" }), dlg = h("dialog");
        const collect = ack => { const p = { academicYearId: ysel.value, classId: cs.value, sectionId: ss.value, acknowledgeDuplicate: ack || undefined }; Object.keys(f).forEach(k => p[k] = f[k].value);
          if (defs.length) { p.custom = {}; Object.keys(cf).forEach(k => p.custom[k] = cf[k].value); } return p; };
        const submit = async ack => { const p = collect(ack); if (rec) p.recordId = rec;
          const r = await ctx.call(rec ? "students.update" : "students.create", p);
          if (r.ok) { dlg.close(); dlg.remove(); go(); box.replaceChildren(msg("ok", "Saved.")); return; }
          if (r.error.code === "POSSIBLE_DUPLICATE") { err.replaceChildren(msg("err", r.error.message), h("button", { class: "secondary", text: "This is a different student — save anyway", onclick: () => submit(true) })); return; }
          err.replaceChildren(msg("err", r.error.message)); };
        dlg.append(h("h2", { text: rec ? "Edit student" : "Add student" }), field("Student ID", f.studentId, "sf1"), field("Full name", f.fullName, "sf2"), field("Class", cs, "sf3"), field("Section", ss, "sf4"), field("Roll no", f.rollNo, "sf5"),
          field("Date of birth", f.dob, "sf6"), field("Father's name", f.fatherName, "sf7"), field("Mother's name", f.motherName, "sf8"), field("Address", f.address, "sf9"), field("Contact", f.contact, "sf10"), cfRows, err,
          h("div", { class: "actions" }, h("button", { text: "Save", onclick: () => submit(false) }), h("button", { class: "secondary", text: "Cancel", onclick: () => { dlg.close(); dlg.remove(); } })));
        document.body.append(dlg); dlg.showModal();
      }
      async function detail(rec) {
        const r = await ctx.call("students.get", { recordId: rec }); if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; } const s = r.data.student;
        const dlg = h("dialog"), err = h("div", { "aria-live": "polite" }), close = () => { dlg.close(); dlg.remove(); };
        const photoBox = h("div"); if (s.photo) photoBox.append(h("img", { src: s.photo, alt: "Photo of " + s.fullName, width: 96 }));
        const pick = h("input", { type: "file", accept: "image/png,image/jpeg", "aria-label": "Photo" });
        pick.addEventListener("change", async () => { if (!pick.files[0]) return; const x = await ctx.call("students.uploadPhoto", { recordId: rec, base64: await readB64(pick.files[0]) }); err.replaceChildren(x.ok ? msg("ok", "Photo saved.") : msg("err", x.error.message)); });
        const doStatus = st2 => async () => { const x = await ctx.call("students.setStatus", { recordId: rec, status: st2 }); if (x.ok) { close(); go(); } else err.replaceChildren(msg("err", x.error.message)); };
        const doDelete = async () => { if (!(await reauth(ctx.api, ctx.session))) return; const t = prompt("Permanent delete. Type the Student ID (" + s.studentId + ") to confirm:"); if (t == null) return;
          const x = await ctx.call("students.delete", { recordId: rec, confirmStudentId: t }); if (x.ok) { close(); go(); } else err.replaceChildren(msg("err", x.error.message)); };
        const dl = h("dl", {}); [["Student ID", s.studentId], ["Class", "Class " + s.className + " " + s.sectionName], ["Roll", s.rollNo], ["Date of birth", s.dob], ["Father", s.fatherName], ["Mother", s.motherName], ["Address", s.address], ["Contact", s.contact], ["Status", s.status]]
          .concat((r.data.customFields || []).map(d => [d.label, (s.custom || {})[d.key] || ""])).forEach(([k, v]) => dl.append(h("dt", { text: k }), h("dd", { text: v || "—" })));
        dlg.append(h("h2", { text: s.fullName }), photoBox, dl, h("h3", { text: "History" }), h("ul", {}, (r.data.history || []).map(x => h("li", { text: x.year + ": Class " + x.className + " " + x.sectionName + ", roll " + x.rollNo + " (" + x.status + ")" }))), pick, err,
          h("div", { class: "actions" }, h("button", { text: "Edit", onclick: () => { close(); form(rec); } }),
            s.status === "ACTIVE" ? h("button", { class: "secondary", text: "Archive", onclick: doStatus("ARCHIVED") }) : h("button", { class: "secondary", text: "Restore", onclick: doStatus("ACTIVE") }),
            s.status === "ARCHIVED" ? h("button", { class: "danger", text: "Delete permanently", onclick: doDelete }) : null, h("button", { class: "secondary", text: "Close", onclick: close })));
        document.body.append(dlg); dlg.showModal();
      }
    }

    /* ---- import / export ---- */
    async function ioTab(root) {
      const box = h("div", { "aria-live": "polite" }), prev = h("div"), file = h("input", { type: "file", accept: ".xlsx", "aria-label": "Excel file" });
      const dl = (action, label, extra) => h("button", { class: "secondary", text: label, onclick: async ev => { ev.target.disabled = true; const r = await ctx.call(action, Object.assign({ academicYearId: ysel.value }, extra)); ev.target.disabled = false;
        if (r.ok) { download(r.data.base64, r.data.fileName); box.replaceChildren(msg("ok", "Downloaded " + r.data.fileName + (r.data.count != null ? " (" + r.data.count + " rows)" : "") + ". Keep it private — it contains personal data.")); } else box.replaceChildren(msg("err", r.error.message)); } });
      let upload = null;
      const preview = async () => {
        if (!file.files[0]) { box.replaceChildren(msg("err", "Choose an .xlsx file first.")); return; }
        upload = { academicYearId: ysel.value, fileName: file.files[0].name, base64: await readB64(file.files[0]) };
        const r = await ctx.call("students.importPreview", upload); prev.replaceChildren(); if (!r.ok) { box.replaceChildren(msg("err", r.error.message)); return; } box.replaceChildren(); const d = r.data;
        prev.append(h("div", { class: "card" }, h("h3", { text: "Preview" }), h("p", { text: d.totalRows + " row(s) read; " + d.validRows + " valid; " + d.errorCount + " problem(s)." }),
          d.errorCount ? msg("err", "Nothing can be imported until every problem is fixed. The whole file is checked; no row is saved partially.") : msg("ok", "The whole file is valid.")));
        if (d.errors.length) { prev.append(h("table", {}, h("thead", {}, h("tr", {}, ["Row", "Column", "Problem"].map(t => h("th", { text: t })))), h("tbody", {}, d.errors.map(e => h("tr", {}, h("td", { text: e.row }), h("td", { text: e.column }), h("td", { text: e.message }))))));
          prev.append(h("p", {}, h("button", { class: "secondary", text: "Download error report (.xlsx)", onclick: async () => { const x = await ctx.call("students.importErrorReport", upload); if (x.ok) download(x.data.base64, x.data.fileName); } }))); }
        if (d.canImport) { prev.append(h("table", {}, h("thead", {}, h("tr", {}, ["Student ID", "Name", "Class", "Roll"].map(t => h("th", { text: t })))), h("tbody", {}, d.preview.map(s => h("tr", {}, h("td", { text: s.studentId }), h("td", { text: s.fullName }), h("td", { text: "Class " + s.className + " " + s.sectionName }), h("td", { text: s.rollNo }))))));
          (d.warnings || []).forEach(w => prev.append(msg("info", typeof w === "string" ? w : w.message)));
          prev.append(h("p", {}, h("button", { text: "Import " + d.validRows + " students", onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("students.import", Object.assign({ confirm: true, expectedCount: d.validRows }, upload)); ev.target.disabled = false;
            if (x.ok) { prev.replaceChildren(); box.replaceChildren(msg("ok", x.data.imported + " students imported.")); } else box.replaceChildren(msg("err", x.error.message)); } }))); }
      };
      root.append(h("div", { class: "card" }, h("h2", { text: "Export / template" }), h("p", { class: "muted", text: "Files are generated on request and are not stored on Drive." }), h("div", { class: "actions" }, dl("students.template", "Download blank template"), dl("students.export", "Export this year's students"))),
        h("div", { class: "card" }, h("h2", { text: "Import" }), h("p", { class: "muted", text: "Use the template. Classes and sections must already exist. Max 5,000 rows." }), isArchivedYear() ? msg("info", "This year is archived and read-only.") : h("div", {}, file, h("button", { text: "Check file", onclick: preview }))), box, prev);
    }

    /* ---- custom fields ---- */
    async function fieldsTab(root) {
      const r = await ctx.call("settings.get"); if (!r.ok) { root.append(msg("err", r.error.message)); return; }
      let defs = (r.data.settings.studentCustomFields || []).map(d => Object.assign({}, d)); const box = h("div", { "aria-live": "polite" }), list = h("div");
      const draw = () => list.replaceChildren(...defs.map((d, i) => { const key = h("input", { value: d.key, "aria-label": "Key" }), label = h("input", { value: d.label, "aria-label": "Label" }), type = select([["text", "Text"], ["number", "Number"], ["date", "Date"], ["choice", "Choice"], ["email", "E-mail"]], d.type),
        opts = h("input", { value: (d.options || []).join(", "), placeholder: "Options, comma separated", "aria-label": "Options" }), req = h("input", { type: "checkbox", checked: !!d.required, "aria-label": "Required" });
        const sync = () => { d.key = key.value; d.label = label.value; d.type = type.value; d.required = req.checked; d.options = type.value === "choice" ? opts.value.split(",").map(x => x.trim()).filter(Boolean) : undefined; opts.hidden = type.value !== "choice"; };
        [key, label, type, opts, req].forEach(x => x.addEventListener("input", sync)); type.addEventListener("change", sync); sync();
        return h("div", { class: "actions" }, key, label, type, opts, h("label", {}, req, " Required"), h("button", { class: "danger small", text: "Remove", onclick: () => { defs.splice(i, 1); draw(); } })); }));
      draw();
      root.append(h("div", { class: "card" }, h("h2", { text: "Custom student fields" }), h("p", { class: "muted", text: "Up to 15 extra fields. Keys: lowercase letters, digits, underscore. Each field becomes a column in the Excel template." }), list,
        h("div", { class: "actions" }, h("button", { class: "secondary", text: "Add field", onclick: () => { defs.push({ key: "", label: "", type: "text" }); draw(); } }),
          h("button", { text: "Save fields", onclick: async () => { const x = await ctx.call("settings.save", { key: "studentCustomFields", value: defs }); box.replaceChildren(x.ok ? msg("ok", "Saved.") : msg("err", x.error.message)); } })), box));
    }
    show("list");
  }
  window.PAGES.students = students;
})();
