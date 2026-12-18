// This file runs on Vercel's server, not in the browser.
// It keeps your Gemini API key secret. Nothing is saved here.
// It looks at the new item (and its photo) and compares it with the
// opposite list (lost <-> found), including their photos.

// Free models to try, in order. If one is busy, the next one is used.
const MODELS = ["gemini-flash-latest", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Keep only short, plain text from the browser
function text(value, max) {
  return String(value || "").slice(0, max);
}
function photo(value) {
  return typeof value === "string" && value.length > 100 && value.length < 200000 ? value : "";
}

export default {
  async fetch(request) {
    // 1. Only accept POST requests from our app
    if (request.method !== "POST") {
      return Response.json({ error: "Please use the app to find matches." }, { status: 405 });
    }

    // 2. Read the new item and the list of possible matches
    const body = await request.json().catch(() => ({}));
    const item = body.item || {};
    const type = item.type === "found" ? "found" : "lost";
    const candidates = (Array.isArray(body.candidates) ? body.candidates : []).slice(0, 10);

    // 3. Get the secret key from Vercel Environment Variables
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json({ error: "API key missing. Add GEMINI_API_KEY in Vercel settings and redeploy." }, { status: 500 });
    }

    // 4. Build the message for Gemini: instructions, the new item, then each candidate
    const parts = [{ text:
      "You help a college Lost and Found desk. A student reported a " + type + " item. " +
      "First describe the new item in one short sentence (object, colour, brand or stickers if clearly visible). " +
      "Use the photo if there is one. Never describe people or personal details. " +
      "Then compare it with each candidate item below (photos and details). " +
      "Give each candidate a match score from 0 to 100 (100 = surely the same object). " +
      "Only include candidates with a score of 50 or more. Give a short reason for each. " +
      'Reply only with JSON in this shape: {"description":"...","matches":[{"id":"...","score":80,"reason":"..."}]}'
    }];

    parts.push({ text: "NEW ITEM: " + text(item.title, 60) + ", category " + text(item.category, 40) +
      ", place " + text(item.place, 40) + ", date " + text(item.date, 10) +
      (photo(item.photo) ? ". Photo:" : ". No photo.") });
    if (photo(item.photo)) parts.push({ inline_data: { mime_type: "image/jpeg", data: item.photo } });

    const ids = [];
    for (const c of candidates) {
      const id = text(c.id, 40);
      ids.push(id);
      parts.push({ text: "CANDIDATE id=" + id + ": " + text(c.title, 60) + ", category " + text(c.category, 40) +
        ", place " + text(c.place, 40) + ", date " + text(c.date, 10) +
        (c.description ? ", AI description: " + text(c.description, 300) : "") +
        (photo(c.photo) ? ". Photo:" : ". No photo.") });
      if (photo(c.photo)) parts.push({ inline_data: { mime_type: "image/jpeg", data: c.photo } });
    }
    if (candidates.length === 0) parts.push({ text: "There are no candidates yet, so matches must be an empty list." });

    // 5. Call Gemini. If it is busy (error 503), wait and try the next free model.
    let geminiReply;
    for (let i = 0; i < MODELS.length; i++) {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/" + MODELS[i] + ":generateContent";
      geminiReply = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      if (geminiReply.ok) break;

      console.log("Gemini error:", MODELS[i], geminiReply.status, await geminiReply.text());
      // 400 or 403 means the key or request is wrong, so trying again will not help
      if (geminiReply.status === 400 || geminiReply.status === 403) break;
      await wait(1000);
    }

    if (!geminiReply.ok) {
      let message = "Gemini could not answer (error " + geminiReply.status + "). Check the Vercel logs.";
      if (geminiReply.status === 429) message = "Free limit reached for now. Please wait a minute and try again.";
      if (geminiReply.status === 503) message = "Gemini is very busy right now. Please wait a minute and try again.";
      return Response.json({ error: message }, { status: 502 });
    }

    // 6. Check Gemini's answer and send it back to the app (best match first)
    try {
      const data = await geminiReply.json();
      const result = JSON.parse(data.candidates[0].content.parts[0].text);
      const matches = (Array.isArray(result.matches) ? result.matches : [])
        .filter((m) => ids.includes(String(m.id)) && Number(m.score) >= 50)
        .map((m) => ({ id: String(m.id), score: Math.min(100, Math.round(Number(m.score))), reason: text(m.reason, 200) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
      return Response.json({ description: text(result.description, 300), matches });
    } catch (e) {
      return Response.json({ error: "Gemini gave an unexpected answer. Please try again." }, { status: 502 });
    }
  }
};
