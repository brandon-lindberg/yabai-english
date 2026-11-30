// Original voices designed in Japanese for these two friends.
export const cast = {
  Aki: { language: "ja", voice: "KI890pimRKeQugcUfTAh", model: "eleven_v3" },
  Yui: { language: "ja", voice: "eEkymXVx4lT1w0sU1D52", model: "eleven_v3" },
  Narrator: { language: "en", voice: "JBFqnCBsd6RMkjVDRZzb", model: "eleven_flash_v2_5" },
};
const voiceLanguages = new Map(Object.values(cast).map(s => [s.voice, s.language]));

export function checkVoice(voiceId, language, id) {
  if (!voiceLanguages.has(voiceId) || voiceLanguages.get(voiceId) !== language) {
    throw Error(`Cue ${id} needs an approved ${language}-base voice (received ${voiceId}).`);
  }
}

const japaneseWriting = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
// Register romanized teaching vocabulary separately from incidental names.
// English spelling alone cannot identify every Japanese word or its purpose.
const romanizedJapanese = /\b(?:moshi(?:[\s-]*moshi)?|ima|doko|eki|higashiguchi|nishiguchi|socchi|watashi|tsuita|matteru|konnichi(?:wa|ha)|arigat(?:ou?|ō))(?=$|[^\p{L}\p{M}])/iu;
// Characters, places and foods used in English narration.
const narratorReference = /\b(?:aki|yui|shinjuku(?: station)?|sushi)\b/giu;
const modelLeadIn = /\b(?:repeat|pronounce|sound out|break down|japanese (?:word|name) for [^.!?]{1,60} is)\s*(?:the (?:word|name)\s+)?[:“‘"']?\s*$/iu;
const modelFollowUp = /^\s*[”’"']?\s+(?:means\b|is pronounced\b|after me\b)/iu;
const quotedModel = /\b(?:say|saying|practice)\s+[“‘"']$/iu;

export function spokenLanguageIssue(text, language, role) {
  const copy = text.normalize("NFKC");
  if (language === "en" && (japaneseWriting.test(copy) || romanizedJapanese.test(copy))) {
    return "Give the Japanese teaching content its own Japanese-voice cue.";
  }
  if (language === "en") {
    for (const match of copy.matchAll(narratorReference)) {
      const before = copy.slice(0, match.index);
      const after = copy.slice(match.index + match[0].length);
      // In “repeat Aki’s question”, the learner repeats the question itself.
      const directModel = modelLeadIn.test(before) && !/^['’]s\b/iu.test(after);
      if (role !== "Narrator" || directModel || quotedModel.test(before) || modelFollowUp.test(after)) {
        return "Use a Japanese-base voice to model this word. Only incidental narrator references are exempt.";
      }
    }
  }
  if (language === "ja" && (!japaneseWriting.test(copy) || /\p{Script=Latin}/u.test(copy))) {
    return "Write the Japanese pronunciation in kana or kanji. Put spoken English in an English-voice cue.";
  }
}

export function checkNarratorHandoffs(cues, narration) {
  const byId = new Map(cues.map(c => [c.id, c]));
  const introductions = new Set();
  const nextJapanese = new Map();
  let next;
  for (const cue of [...cues].reverse()) {
    nextJapanese.set(cue.id, next);
    if (cue.language === "ja") next = cue;
  }
  for (const [id, copy] of narration) {
    const text = copy.split(" *[")[0];
    if (!/\b(?:Aki|Yui)\b/.test(text)) continue;
    const match = / \*\[Models ([^\]]+)\.\]\*/.exec(copy);
    const direct = Array.from(text.matchAll(/(?:copy the way |listen to (?:how )?|after |(?:^|[.!?] )now |(?:^|[.!?] )first, )(Aki|Yui)\b/gi)).at(-1)?.[1];
    if (!match) {
      if (!direct && copy.includes("*[Cast context.]*")) continue;
      throw Error("Narrator " + id + " needs the named speaker and model cue, or an incidental cast note.");
    }
    const targets = match[1].split(", ").map(entry => {
      const pair = /^(\d+\.\d+[a-z]) (Aki|Yui)$/.exec(entry);
      if (!pair || byId.get(pair[1])?.role !== pair[2]) {
        throw Error("Narrator " + id + " expects " + (pair?.[2] ?? "a character") + " at " + (pair?.[1] ?? entry));
      }
      return byId.get(pair[1]);
    });
    if (direct && targets[0].role.toLowerCase() !== direct.toLowerCase()) {
      throw Error("Narrator " + id + " introduces " + direct + " but the annotated model uses " + targets[0].role);
    }
    if (direct) {
      if (nextJapanese.get(id)?.id !== targets[0].id) throw Error("Narrator " + id + " introduces " + direct + " before the wrong model.");
    }
    const upcoming = nextJapanese.get(id);
    if (upcoming && targets.includes(upcoming) && text.includes(upcoming.role)) introductions.add(upcoming.id);
  }
  return introductions;
}
