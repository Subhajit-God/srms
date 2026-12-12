(function () {
  const out = document.getElementById("out"), t = new URLSearchParams(location.search).get("t") || "";
  const show = (cls, head, text) => { out.replaceChildren(); const d = document.createElement("div"); d.className = "msg " + cls; const s = document.createElement("strong"); s.textContent = head; const p = document.createElement("p"); p.textContent = text; d.append(s, p); out.append(d); };
  (async () => {
    if (!/^vt_[a-f0-9]{64}$/.test(t)) { show("err", "Not recognised", "This verification code is not recognised."); return; }
    const r = await window.SRMS_API.call("public.verify", { token: t });
    if (!r.ok) { show("err", "Not recognised", r.error.message || "This verification code is not recognised."); return; }
    const d = r.data; document.title = "Verify Result — " + d.school;
    const lines = [d.school, d.evaluation + " — " + d.academicYear, d.publishedOn ? "Published on " + String(d.publishedOn).slice(0, 10) : ""].filter(Boolean).join(" · ");
    show(d.status === "VALID" ? "ok" : "info", d.status === "VALID" ? "Valid result" : d.status === "SUPERSEDED" ? "Replaced by a corrected version" : "Withdrawn", lines + ". " + d.message);
  })().catch(() => show("err", "Error", "Something went wrong. Please try again."));
})();
