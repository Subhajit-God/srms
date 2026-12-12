// Notices & Calendar (stage 19). Plain text only; drafts stay private until published.
(function () {
  const { h, msg, field, select } = window.UI;
  const td = v => h("td", { text: v === null || v === undefined || v === "" ? "—" : String(v) });
  const TYPES = [["EXAM", "Exam"], ["RESULT", "Result day"], ["HOLIDAY", "Holiday"], ["PARENT_MEETING", "Parent meeting"], ["EVENT", "Event"], ["DEADLINE", "Deadline"]];
  async function notices(ctx) {
    const box = h("div", { "aria-live": "polite" }), nArea = h("div"), cArea = h("div");
    const form = (title, fields, submit, onDone) => { const err = h("div"); const f = h("form", { class: "card", novalidate: "" }, h("h3", { text: title }), ...fields, err, h("button", { type: "submit", text: "Save" })); f.addEventListener("submit", async ev => { ev.preventDefault(); const x = await submit(); if (x.ok) onDone(); else err.replaceChildren(msg("err", x.error.message)); }); return f; };
    async function loadN() {
      const r = await ctx.call("notices.list", {}); nArea.replaceChildren(); if (!r.ok) { nArea.append(msg("err", r.error.message)); return; }
      const t = h("input", { maxlength: 120 }), b = h("textarea", { rows: 3, maxlength: 1000 }), pa = h("input", { type: "date" }), ex = h("input", { type: "date" }), st = select([["DRAFT", "Draft (private)"], ["PUBLISHED", "Published"]], "DRAFT");
      nArea.append(h("h2", { text: "Notices" }), form("New notice", [field("Title", t, "nt_t"), field("Text (plain text only)", b, "nt_b"), field("Show from (optional)", pa, "nt_pa"), field("Hide after (optional)", ex, "nt_ex"), field("Status", st, "nt_st")],
        () => ctx.call("notices.save", { title: t.value, body: b.value, publishAt: pa.value || undefined, expiryAt: ex.value || undefined, status: st.value }), () => { box.replaceChildren(msg("ok", "Notice saved.")); loadN(); }));
      nArea.append(r.data.notices.length ? h("div", { style: "overflow:auto" }, h("table", { id: "ntTable" }, h("thead", {}, h("tr", {}, ["Title", "Status", "Visible now", "From", "Until", ""].map(x => h("th", { text: x })))), h("tbody", {}, r.data.notices.map(n => h("tr", {}, td(n.title), td(n.status), td(n.live ? "Yes" : "No"), td(n.publishAt), td(n.expiryAt),
        h("td", {}, h("button", { class: "secondary", text: n.status === "PUBLISHED" ? "Unpublish" : "Publish", onclick: async () => { const x = await ctx.call("notices.setStatus", { id: n.id, status: n.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED" }); if (x.ok) loadN(); else box.replaceChildren(msg("err", x.error.message)); } }), " ",
          h("button", { class: "danger", text: "Delete", "aria-label": "Delete notice " + n.title, onclick: async () => { if (!confirm("Delete this notice?")) return; const x = await ctx.call("notices.delete", { id: n.id }); if (x.ok) loadN(); else box.replaceChildren(msg("err", x.error.message)); } }))))))) : h("p", { class: "muted", text: "No notices yet." }));
    }
    async function loadC() {
      const r = await ctx.call("calendar.list", {}); cArea.replaceChildren(); if (!r.ok) { cArea.append(msg("err", r.error.message)); return; }
      const t = h("input", { maxlength: 120 }), ty = select(TYPES, "EXAM"), s = h("input", { type: "date" }), e = h("input", { type: "date" }), n = h("input", { maxlength: 200 });
      cArea.append(h("h2", { text: "Academic calendar" }), form("New event", [field("Title", t, "cl_t"), field("Type", ty, "cl_ty"), field("Start date", s, "cl_s"), field("End date (optional)", e, "cl_e"), field("Note (optional)", n, "cl_n")],
        () => ctx.call("calendar.save", { title: t.value, eventType: ty.value, startDate: s.value, endDate: e.value || undefined, notes: n.value || undefined }), () => { box.replaceChildren(msg("ok", "Event saved.")); loadC(); }));
      cArea.append(r.data.events.length ? h("div", { style: "overflow:auto" }, h("table", { id: "clTable" }, h("thead", {}, h("tr", {}, ["Title", "Type", "From", "To", ""].map(x => h("th", { text: x })))), h("tbody", {}, r.data.events.map(v => h("tr", {}, td(v.title), td((TYPES.find(x => x[0] === v.eventType) || [0, v.eventType])[1]), td(v.startDate), td(v.endDate),
        h("td", {}, h("button", { class: "danger", text: "Delete", "aria-label": "Delete event " + v.title, onclick: async () => { if (!confirm("Delete this event?")) return; const x = await ctx.call("calendar.delete", { id: v.id }); if (x.ok) loadC(); else box.replaceChildren(msg("err", x.error.message)); } }))))))) : h("p", { class: "muted", text: "No events yet." }));
    }
    ctx.root.append(h("h1", { text: "Notices & Calendar" }), h("p", { class: "muted", text: "Notices are plain text. Only published, in-date notices appear on the public page." }), box, nArea, cArea); await Promise.all([loadN(), loadC()]);
  }
  window.PAGES.notices = notices;
})();
