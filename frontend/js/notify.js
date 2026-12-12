// Notifications (stage 22): e-mail + Firebase push. Plain text only, no innerHTML.
(function () {
  const { h, msg, field, select, reauth } = window.UI;
  const td = v => h("td", { text: v === null || v === undefined || v === "" ? "—" : String(v) });
  const FB = "https://www.gstatic.com/firebasejs/10.12.2/";
  const loadScript = src => new Promise((ok, no) => { if (document.querySelector('script[src="' + src + '"]')) return ok(); const s = h("script", { src: src }); s.onload = ok; s.onerror = () => no(new Error("load")); document.head.append(s); });
  async function enablePush(ctx, say) {
    const cfg = window.FIREBASE_CONFIG;
    if (!cfg) { say("err", "Firebase is not configured in js/firebase-config.js yet. See the deployment guide."); return false; }
    if (!("serviceWorker" in navigator) || !("Notification" in window)) { say("err", "This browser does not support push notifications."); return false; }
    const perm = await Notification.requestPermission(); if (perm !== "granted") { say("err", "Notifications are blocked for this site in the browser."); return false; }
    try {
      await loadScript(FB + "firebase-app-compat.js"); await loadScript(FB + "firebase-messaging-compat.js");
      if (!window.firebase.apps.length) window.firebase.initializeApp(cfg);
      const reg = await navigator.serviceWorker.register("firebase-messaging-sw.js"), m = window.firebase.messaging();
      const token = await m.getToken({ vapidKey: cfg.vapidKey, serviceWorkerRegistration: reg }); if (!token) { say("err", "The browser did not give a push token."); return false; }
      m.onMessage(p => { const n = p && p.notification; if (n) say("info", (n.title || "") + ": " + (n.body || "")); });
      const label = (navigator.userAgent.match(/(Firefox|Edg|Chrome|Safari)/) || ["Browser"])[0] + " on " + (navigator.platform || "device");
      const r = await ctx.call("notify.registerDevice", { token: token, label: label.substring(0, 40) }); if (!r.ok) { say("err", r.error.message); return false; }
      return true;
    } catch (e) { say("err", "Could not turn on push. Check the Firebase settings and that notifications are allowed."); return false; }
  }
  async function notify(ctx) {
    ctx.root.append(h("h1", { text: "Notifications" }), h("p", { class: "muted", text: "Choose what the school system tells you (and students) by e-mail and by browser push. Both are free: e-mail uses Google's daily quota, push uses Firebase Cloud Messaging." }));
    const box = h("div", { "aria-live": "polite" }), area = h("div"); ctx.root.append(box, area); const say = (c, t) => box.replaceChildren(msg(c, t));
    let g = null, ev = {};
    async function load() {
      const r = await ctx.call("notify.get", {}); if (!r.ok) { area.replaceChildren(msg("err", r.error.message)); return; } g = r.data; ev = {}; g.events.forEach(e => { ev[e.action] = { admin: e.admin, student: e.student }; }); draw();
    }
    const chk = (id, on, label) => { const c = h("input", { type: "checkbox", id: id }); c.checked = !!on; return [c, h("label", { for: id, text: " " + label })]; };
    function draw() {
      const cfg = g.config, extra = h("input", { id: "nt_extra", maxlength: 600, value: cfg.extraEmails.join(", "), placeholder: "name@example.com, other@example.com" }), cap = h("input", { id: "nt_cap", type: "number", min: 1, max: 90, value: cfg.adminDailyCap }),
        fsel = select([["", g.studentEmailFields.length ? "First e-mail field" : "No e-mail field yet"]].concat(g.studentEmailFields.map(f => [f.key, f.label])), cfg.studentEmailField);
      const [aE, aEl] = chk("nt_ae", cfg.adminEmail, "E-mail me"), [aP, aPl] = chk("nt_ap", cfg.adminPush, "Push to my devices"), [sE, sEl] = chk("nt_se", cfg.studentEmail, "E-mail students (only those with an address saved)");
      const groups = {}; g.events.forEach(e => (groups[e.group] = groups[e.group] || []).push(e));
      const boxes = {}; const rows = []; Object.keys(groups).forEach(gr => { rows.push(h("tr", {}, h("th", { colspan: 3, text: gr }))); groups[gr].forEach(e => { const a = h("input", { type: "checkbox", "aria-label": "Tell me: " + e.label }), s = e.studentCapable ? h("input", { type: "checkbox", "aria-label": "Tell students: " + e.label }) : null; a.checked = e.admin; if (s) s.checked = e.student; boxes[e.action] = { a, s };
        rows.push(h("tr", {}, td(e.label), h("td", {}, a), s ? h("td", {}, s) : td("—"))); }); });
      const onSave = async () => {
        const events = {}; Object.keys(boxes).forEach(k => { events[k] = { admin: boxes[k].a.checked, student: boxes[k].s ? boxes[k].s.checked : false }; });
        const list = extra.value.split(/[,\s;]+/).filter(Boolean), changed = JSON.stringify(list.map(x => x.toLowerCase())) !== JSON.stringify(cfg.extraEmails); if (changed && !(await reauth(ctx.api, ctx.session))) return;
        const r = await ctx.call("notify.save", { adminEmail: aE.checked, adminPush: aP.checked, studentEmail: sE.checked, adminDailyCap: Number(cap.value), extraEmails: list, studentEmailField: fsel.value, events: events });
        if (r.ok) { g = r.data; say("ok", "Saved."); draw(); } else say("err", r.error.message);
      };
      const test = ch => h("button", { class: "secondary", id: "nt_t" + ch, text: ch === "EMAIL" ? "Send test e-mail" : "Send test push", onclick: async () => { const r = await ctx.call("notify.test", { channel: ch }); say(r.ok ? "ok" : "err", r.ok ? "Test sent." : r.error.message); load2(); } });
      const load2 = async () => { const r = await ctx.call("notify.get", {}); if (r.ok) { g.log = r.data.log; logCard(); } };
      const logHost = h("div"); const logCard = () => logHost.replaceChildren(h("h3", { text: "Recent deliveries" }), g.log.length ? h("div", { style: "overflow:auto" }, h("table", { id: "ntLog" }, h("thead", {}, h("tr", {}, ["When (UTC)", "What", "Channel", "Result", "Count", "Note"].map(x => h("th", { text: x })))), h("tbody", {}, g.log.map(l => h("tr", {}, td(String(l.t).replace("T", " ").substring(0, 16)), td(l.a), td(l.ch), td(l.s), td(l.n), td(l.note)))))) : h("p", { class: "muted", text: "Nothing sent yet." })); logCard();
      area.replaceChildren(
        h("div", { class: "card" }, h("h2", { text: "Where to send" }), h("p", { class: "muted", text: "Admin e-mail: " + (g.adminEmail || "—") + ". Free Google e-mail allowance left today: " + g.quotaRemaining + "." }), h("div", {}, aE, aEl), h("div", {}, aP, aPl), h("div", {}, sE, sEl),
          h("div", { class: "actions" }, field("Also e-mail these addresses (up to 5)", extra, "nt_extra_f"), field("Admin e-mails per day (max)", cap, "nt_cap_f"), field("Student e-mail field", fsel, "nt_field")),
          h("p", { class: "muted", text: g.studentEmailFieldInUse ? g.studentsWithEmail + " student(s) have an address in “" + g.studentEmailFieldInUse + "”." : "Add a custom field of type E-mail in Students → Custom fields, then fill it for students who should get e-mails." })),
        h("div", { class: "card" }, h("h2", { text: "Push on this device" }), h("p", { class: "muted", text: g.push.serverReady ? "Server push is set up." : "Server push is not set up yet (add FCM_SERVICE_ACCOUNT in Script Properties)." }),
          g.push.devices.length ? h("ul", {}, g.push.devices.map(d => h("li", {}, d.label + " — added " + String(d.addedAt).substring(0, 10) + " ", h("button", { class: "danger small", text: "Remove", "aria-label": "Remove device " + d.label, onclick: async () => { const r = await ctx.call("notify.removeDevice", { id: d.id }); if (r.ok) load(); else say("err", r.error.message); } })))) : h("p", { class: "muted", text: "No devices yet." }),
          h("div", { class: "actions" }, h("button", { id: "ntPush", text: "Turn on push on this device", onclick: async () => { if (await enablePush(ctx, say)) { say("ok", "Push turned on for this device."); load(); } } }), test("PUSH"), test("EMAIL"))),
        h("div", { class: "card" }, h("h2", { text: "What to be told about" }), h("p", { class: "muted", text: "Tick the events you want. The student column exists only where a student message makes sense; students never receive marks, names or ranks." }),
          h("div", { style: "overflow:auto;max-height:28rem" }, h("table", { id: "ntEvents" }, h("thead", {}, h("tr", {}, h("th", { text: "Event" }), h("th", { text: "Me" }), h("th", { text: "Students" }))), h("tbody", {}, rows))), h("div", { class: "actions" }, h("button", { id: "ntSave", text: "Save", onclick: onSave }))),
        h("div", { class: "card" }, logHost));
    }
    await load();
  }
  window.PAGES.notify = notify;
})();
