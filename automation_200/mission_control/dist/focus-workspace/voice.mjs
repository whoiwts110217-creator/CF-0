/** Web Speech when the browser has it. Typing always works. */

export function createVoice({ Recognition, onFinal, onStatus }) {
  if (!Recognition) {
    return {
      supported: false,
      start() {
        onStatus("Speech recognition is not available in this browser. Type the command.");
      },
      stop() {},
    };
  }
  let rec = null;
  return {
    supported: true,
    start() {
      try {
        rec = new Recognition();
        rec.lang = "en-US";
        rec.interimResults = false;
        rec.continuous = false;
        rec.onresult = event => {
          const text = event.results?.[0]?.[0]?.transcript || "";
          if (text.trim()) onFinal(text.trim());
        };
        rec.onerror = event => {
          const code = event?.error || "error";
          onStatus(code === "not-allowed" || code === "service-not-allowed"
            ? "Microphone permission was denied. Type the command."
            : `Speech recognition stopped (${code}). Type the command.`);
        };
        rec.onend = () => onStatus("");
        rec.start();
        onStatus("Listening…");
      } catch {
        onStatus("Speech recognition did not start. Type the command.");
      }
    },
    stop() {
      try { rec?.stop(); } catch { /* already stopped */ }
    },
  };
}

export function speak(text, enabled) {
  if (!enabled || typeof speechSynthesis === "undefined" || !text) return;
  try {
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 280));
    utterance.rate = 1;
    speechSynthesis.speak(utterance);
  } catch {
    /* autoplay or missing voice is not a failed command */
  }
}
