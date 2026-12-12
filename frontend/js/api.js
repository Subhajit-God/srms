// Tiny API client. text/plain avoids a CORS preflight against Apps Script.
window.SRMS_API = (function () {
  async function call(action, params) {
    const cfg = window.SRMS_CONFIG;
    if (!cfg.API_URL) return { ok: false, error: { code: "CONFIG", message: "API_URL is not configured in js/config.js." } };
    try {
      const res = await fetch(cfg.API_URL, {
        method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(Object.assign({ action: action }, params || {})), redirect: "follow"
      });
      return await res.json();
    } catch (e) {
      return { ok: false, error: { code: "NETWORK", message: "Could not reach the server. Check your connection and try again." } };
    }
  }
  return { call: call };
})();
