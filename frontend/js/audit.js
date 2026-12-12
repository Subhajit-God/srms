// Audit Log (stage 19): read-only viewer. There is no way to edit or delete entries.
(function () {
  const { h, msg, field, select } = window.UI;
  const td = v => h("td", { text: v === null || v === undefined || v === "" ? "—" : String(v) });
  async function audit(ctx) {
    const box = h("div", { "aria-live": "polite" }), area = h("div"); let page = 1;
    const from = h("input", { type: "date" }), to = h("input", { type: "date" }), actor = h("input", { maxlength: 100 }), act = select([["", "Any action"]], ""), et = select([["", "Any record type"]], "");
    const params = () => ({ from: from.value || undefined, to: to.value || undefined, actor: actor.value || undefined, auditAction: act.value || undefined, entityType: et.value || undefined });
    async function load() {
      const r = await ctx.call("audit.list", Object.assign(params(), { page: page, pageSize: 50 })); area.replaceChildren(); if (!r.ok) { area.append(msg("err", r.error.message)); return; } const d = r.data;
      if (act.options.length === 1) { d.actions.forEach(a => act.append(h("option", { value: a, text: a }))); d.entityTypes.forEach(a => et.append(h("option", { value: a, text: a }))); }
      const pages = Math.max(1, Math.ceil(d.total / d.pageSize));
      area.append(h("p", { class: "muted", text: d.total + " record(s). The audit log is read-only and cannot be edited or deleted." }), d.rows.length ? h("div", { style: "overflow:auto" }, h("table", { id: "auTable" }, h("thead", {}, h("tr", {}, ["Time", "Who", "Action", "Record type", "Record ID", "Details"].map(x => h("th", { text: x })))), h("tbody", {}, d.rows.map(x => h("tr", {}, td(String(x.timestamp).slice(0, 19).replace("T", " ")), td(x.actor), td(x.action), td(x.entityType), td(x.entityId), td(x.details))))))
        : msg("info", "No records match."), h("div", { class: "actions" }, h("button", { class: "secondary", text: "Previous", disabled: page <= 1, onclick: () => { page--; load(); } }), h("span", { text: "Page " + page + " of " + pages }), h("button", { class: "secondary", text: "Next", disabled: page >= pages, onclick: () => { page++; load(); } })));
    }
    const exportBtn = h("button", { class: "secondary", text: "Export Excel", onclick: async ev => { ev.target.disabled = true; const x = await ctx.call("audit.export", params()); ev.target.disabled = false; if (!x.ok) { box.replaceChildren(msg("err", x.error.message)); return; } const bin = atob(x.data.base64), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); const u = URL.createObjectURL(new Blob([a])), l = h("a", { href: u, download: x.data.fileName }); document.body.append(l); l.click(); l.remove(); box.replaceChildren(msg("ok", "Downloaded " + x.data.fileName + ". Keep it private.")); } });
    ctx.root.append(h("h1", { text: "Audit Log" }), h("div", { class: "card" }, h("div", { class: "actions" }, field("From", from, "au_f"), field("To", to, "au_t"), field("Who", actor, "au_a"), field("Action", act, "au_ac"), field("Record type", et, "au_e"), h("button", { id: "auGo", text: "Apply", onclick: () => { page = 1; load(); } }), exportBtn)), box, area); await load();
  }
  window.PAGES.audit = audit;
})();
