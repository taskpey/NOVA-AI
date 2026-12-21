// api/tts.js - NOVA ki awaaz (ElevenLabs). Roman Urdu -> Urdu script -> ElevenLabs -> mp3.
// Vercel Environment Variables:
//   ELEVENLABS_API_KEY  (zaroori)   ElevenLabs ki API key
//   ELEVEN_VOICE_ID     (optional)  Voice Library se chuni hui voice ki ID (default: Adam)
//   ELEVEN_MODEL        (optional)  default "eleven_v3" (Urdu support), tez magar Urdu ke baghair: "eleven_flash_v2_5"
//   ELEVEN_LANG         (optional)  default "ur"
//   URDU_SCRIPT=0       (optional)  Roman Urdu ko Urdu script mein badalna band karna
//   NOVA_APP_SECRET, GEMINI_API_KEY, GEMINI_MODEL: pehle wali hi

const GEMINI = (m) => `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

async function toUrduScript(text, apiKey) {
  const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
  const prompt =
    "Neeche diye gaye Roman Urdu text ko saaf Urdu script mein likho (aam boli jane wali Urdu, sahi imla). " +
    "English ke alfaaz, naam aur numbers Latin mein jaisay hain waisay hi rehne do. " +
    "Sirf badla hua text do, koi wazahat ya quotes nahi.\n\nText: " + text;
  const call = (withThinking) =>
    fetch(GEMINI(model), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: Object.assign(
          { temperature: 0, maxOutputTokens: 800 },
          withThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}
        ),
      }),
    });
  let r = await call(true);
  if (r.status === 400) r = await call(false);
  if (!r.ok) return text;
  const d = await r.json();
  const parts = (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || [];
  const out = parts.map((p) => p.text || "").join("").trim();
  return out || text;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const secret = process.env.NOVA_APP_SECRET;
  if (secret && req.headers["x-nova-key"] !== secret)
    return res.status(401).json({ error: "unauthorized" });

  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return res.status(500).json({ error: "ELEVENLABS_API_KEY set nahi hai" });

  let text = String((req.body && req.body.text) || "").trim().slice(0, 700);
  if (!text) return res.status(400).json({ error: "text khali hai" });

  const voice = process.env.ELEVEN_VOICE_ID || "pNInz6obpgDQGcFmaJgB";
  const model = process.env.ELEVEN_MODEL || "eleven_v3";
  const lang = process.env.ELEVEN_LANG || "ur";

  try {
    const gKey = process.env.GEMINI_API_KEY;
    if (gKey && process.env.URDU_SCRIPT !== "0" && /[A-Za-z]{3,}/.test(text)) {
      try { text = await toUrduScript(text, gKey); } catch (e) { /* asli text hi bhejo */ }
    }

    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`;
    const synth = (withLang) =>
      fetch(url, {
        method: "POST",
        headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
        body: JSON.stringify(
          Object.assign(
            { text, model_id: model, voice_settings: { stability: 0.5, similarity_boost: 0.75 } },
            withLang ? { language_code: lang } : {}
          )
        ),
      });

    let r = await synth(true);
    if (r.status === 400 || r.status === 422) r = await synth(false);
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      return res.status(502).json({ error: "ElevenLabs " + r.status + ": " + detail });
    }
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).send(buf);
  } catch (e) {
    return res.status(500).json({ error: String(e) });
  }
};
