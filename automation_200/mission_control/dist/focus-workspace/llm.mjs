/** Optional model. The office loop does not call this unless the owner sends one line. */

export function createLlm() {
  let endpoint = "";
  return {
    configured() { return Boolean(endpoint); },
    setEndpoint(url) { endpoint = String(url || "").trim(); },
    async complete(prompt) {
      if (!endpoint) {
        return { ok: false, reason: "No LLM endpoint is configured. Local matching still works." };
      }
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ prompt: String(prompt || "").slice(0, 2000) }),
        });
        if (!response.ok) return { ok: false, reason: `Endpoint returned HTTP ${response.status}.` };
        const data = await response.json();
        const text = data.reply || data.text || data.output || "";
        if (!text) return { ok: false, reason: "Endpoint returned no reply text." };
        return { ok: true, text: String(text).slice(0, 2000) };
      } catch {
        return { ok: false, reason: "The endpoint could not be reached. Nothing was invented locally." };
      }
    },
  };
}
