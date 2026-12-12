// Small DOM helpers. Everything user-supplied goes through textContent / value — never innerHTML.
window.UI = (function () {
  function h(tag, props) {
    const el = document.createElement(tag);
    Object.keys(props || {}).forEach(k => {
      const v = props[k];
      if (k === "class") el.className = v; else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "text") el.textContent = v; else if (v === true) el.setAttribute(k, ""); else if (v !== false && v != null) el.setAttribute(k, v);
    });
    for (let i = 2; i < arguments.length; i++) { const c = arguments[i]; if (c == null) continue; (Array.isArray(c) ? c : [c]).forEach(x => el.append(x instanceof Node ? x : document.createTextNode(String(x)))); }
    return el;
  }
  function msg(cls, text) { return h("div", { class: "msg " + cls, role: cls === "err" ? "alert" : "status", text: text }); }
  function field(label, input, id) { input.id = id; return h("div", {}, h("label", { for: id, text: label }), input); }
  function select(opts, value) { const s = h("select"); opts.forEach(o => s.append(h("option", { value: o[0], text: o[1], selected: o[0] === value }))); return s; }
  // Password re-entry for sensitive actions. Resolves true when the server accepted it.
  function reauth(api, session) {
    return new Promise(resolve => {
      const pw = h("input", { type: "password", autocomplete: "current-password", id: "rePw" }), err = h("div");
      const dlg = h("dialog", {}, h("h2", { text: "Confirm your password" }), h("p", { class: "muted", text: "This action needs a recent password confirmation." }),
        h("label", { for: "rePw", text: "Password" }), pw, err,
        h("div", { class: "actions" },
          h("button", { text: "Confirm", onclick: async ev => { ev.target.disabled = true; const r = await api.call("auth.reauth", { sessionToken: session(), password: pw.value }); ev.target.disabled = false;
            if (r.ok) { dlg.close(); dlg.remove(); resolve(true); } else { err.replaceChildren(msg("err", r.error.message)); } } }),
          h("button", { class: "secondary", text: "Cancel", onclick: () => { dlg.close(); dlg.remove(); resolve(false); } })));
      document.body.append(dlg); dlg.showModal(); pw.focus();
    });
  }
  return { h: h, msg: msg, field: field, select: select, reauth: reauth };
})();
