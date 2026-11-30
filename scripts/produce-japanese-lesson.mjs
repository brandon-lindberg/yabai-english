// Local production tool. Run with node --env-file=.env.local from the project root.
// Arguments: lesson Markdown, clip-cache directory, and optionally --generate.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { cast, checkVoice, spokenLanguageIssue, checkNarratorHandoffs } from "./lesson-voices.mjs";

const [source, target, mode] = process.argv.slice(2);
if (!source || !target || (mode && !["--generate", "--verify-sequence"].includes(mode))) {
  throw Error("Expected a lesson and cache directory [--generate], or a lesson and sequence file --verify-sequence.");
}
const saved = mode === "--verify-sequence" ? JSON.parse(await readFile(target, "utf8")) : null;
if (mode === "--verify-sequence" && !Array.isArray(saved)) throw Error("Expected a recording sequence array.");
const directory = saved ? path.dirname(saved.find(c => c.file)?.file ?? target) : target;

const selectedTakes = JSON.parse(await readFile(new URL("../lessons/audio/ja/n5/01-takes.json", import.meta.url), "utf8"));
const recordingBreaks = new Set();

// Selected N5 teaching takes, keyed by character and learner-facing target.
// Keep these separate from conversational readings of the same words.
const pronunciationRetakes = {
  "Aki:もしもし。": { text: "「もしもし」。", seed: 542 },
  "Aki:も。": { text: "「モ」。", seed: 542 },
  "Aki:し。": { text: "「シ」。", seed: 542 },
  "Yui:そっち。": { text: "そっち。", seed: 101, conversationalPace: true },
  "Yui:どこ？": { text: "どこ？", seed: 573 },
  "Yui:ど。": { text: "「ド」。", seed: 542 },
  "Yui:こ。": { text: "「コ」。", seed: 542 },
  "Yui:いま。": { text: "いま。", seed: 541 },
  "Yui:駅。": { text: "えき。", seed: 541 },
  "Yui:つ。": { text: "つ。", seed: 541 },
  "Yui:い。": { text: "い。", seed: 541 },
  "Aki:駅に。": { text: "「えきに」。", seed: 733 },
  "Yui:ち。": { text: "「チ」。", seed: 733 },
  "Yui:駅に。": { text: "「えきに」。", seed: 542 },
  "Aki:そっちは？": { text: "そっちは……？", seed: 572 },
  "Aki:そっち。": { text: "「そっち」。", seed: 542 },
  "Aki:東口。": { text: "「ひがしぐち」。", seed: 542 },
  "Aki:ひ。": { text: "「ひ」。", seed: 573 },
  "Aki:ひがし。": { text: "ひがし。", seed: 541 },
  "Aki:ぐち。": { text: "愚痴……。", seed: 576 },
  "Yui:西口。": { text: "にしぐち。", seed: 541 },
  "Yui:し。": { text: "「シ」。", seed: 542 },
  "Yui:ぐ。": { text: "「グ」。", seed: 542 },
  "Yui:にいるよ。": { text: "「にいるよ」。", seed: 542 },
  "Aki:いる。": { text: "「いる」。", seed: 542 },
  "Yui:待ってるね。": { text: "「待ってるね」。", seed: 573 },
  "Aki:行く。": { text: "いく。", seed: 541 },
};
const spokenReading = text => text.replaceAll("今。", "いま。").replaceAll("東。", "ひがし。");
const [brief, recording] = (await readFile(source, "utf8")).split("## Recording script");
const script = recording?.split("## Companion flashcards")[0];
const passLine = brief.split("\n").find(line => line.startsWith("- **Recording pass**"));
const pass = passLine && /^- \*\*Recording pass\*\* — (Aki|Yui) \/ ([1-9]\d{0,8})$/.exec(passLine);
if (passLine && !pass) throw Error("Invalid character recording pass.");
const passRole = pass?.[1];
const passSeed = pass && Number(pass[2]);
const retakePace = 0.93;
if (!script) throw Error("Recording script section missing.");
const cues = [];
const clips = new Map();
const ids = new Set();
const dialogueCopy = new Map();
const breakdowns = new Map();
const wholeWordPrompts = new Set();
const issues = [];
const narratorCopy = new Map();
for (const line of script.split("\n").filter(line => line.startsWith("- "))) {
  const match = /^- `([\w.]+)` \*\*(\w+)\*\* · (.+)$/.exec(line);
  if (!match || ids.has(match[1])) throw Error("Malformed or duplicate recording cue.");
  const [, id, role, copy] = match;
  ids.add(id);
  if (copy.includes("*[Start a new recording.]*")) recordingBreaks.add(id);
  if (role === "Learner") {
    const pause = /^\*\[(\d+) seconds of silence\]\*/.exec(copy);
    if (!pause || !Number(pause[1])) throw Error("Missing learner pause at " + id);
    cues.push({ id, role, seconds: Number(pause[1]) });
    continue;
  }
  if (!Object.hasOwn(cast, role)) throw Error("Unknown voice at " + id);
  const speaker = cast[role];
  if (role === "Narrator") narratorCopy.set(id, copy);
  const text = copy.split(" *[")[0];
  const target = / \*\[Build to ([^\]]+)\]\*/u.exec(copy)?.[1];
  if (speaker.language === "ja" && text.includes("・") && !target) throw Error("Breakdown needs a whole-word target at " + id);
  if (target) {
    if (speaker.language !== "ja") throw Error("Breakdown must start on a Japanese model at " + id);
    breakdowns.set(id, target);
  }
  if (copy.includes("*[Whole-word prompt.]*")) wholeWordPrompts.add(id);
  checkVoice(speaker.voice, speaker.language, id);
  const issue = spokenLanguageIssue(text, speaker.language, role);
  if (issue) issues.push(id + ": " + issue);
  const spoken = role === "Narrator" ? text : spokenReading(text);
  dialogueCopy.set(id, text);
  const modelNote = / \*\[Pronunciation model\.( Play twice\.)?\]\*/.exec(copy);
  if (speaker.language === "ja" && (modelNote || spoken.includes("・"))) {
    // Model each target as an utterance with its own attack and release.
    // Character alignment inside a connected word is not a pronunciation take.
    const targets = spoken.includes("・")
      ? spoken.replace(/[。？]$/, "").split("・").map(sound => sound + "。")
      : [spoken];
    const files = [];
    for (const targetText of targets) {
      const take = pronunciationRetakes[role + ":" + targetText];
      const request = {
        text: take?.text ?? targetText, modelId: speaker.model, outputFormat: "mp3_44100_128", languageCode: "ja",
        voiceSettings: take?.conversationalPace ? { stability: 0.5 } : { stability: 0.5, speed: 0.8 },
        seed: role === passRole ? passSeed : take?.seed ?? 531,
      };
      const key = createHash("sha256").update(JSON.stringify([speaker.voice, request])).digest("hex");
      const file = path.join(path.resolve(directory), key + ".mp3");
      clips.set(key, {file, speaker, role, request, id, model: true});
      files.push(file);
    }
    cues.push({id, role, language: speaker.language, voiceId: speaker.voice, key: path.basename(files[0], ".mp3"), file: files[0],
      modelFiles: modelNote?.[1] ? [...files, ...files] : files});
    continue;
  }
  const selectedText = selectedTakes.conversation[role + ":" + spoken];
  const request = role === "Narrator" ? {
    text, modelId: speaker.model, outputFormat: "mp3_44100_128", languageCode: "en",
    voiceSettings: { stability: 0.62, similarityBoost: 0.75 },
  } : {
    text: selectedText ?? spoken, modelId: speaker.model, outputFormat: "mp3_44100_128",
    languageCode: "ja", voiceSettings: role === passRole ? { stability: 0.5, speed: retakePace } : { stability: 0.5 },
    seed: role === passRole ? passSeed : selectedText ? 721 : 693,
  };
  const key = createHash("sha256").update(JSON.stringify([speaker.voice, request])).digest("hex");
  const file = path.join(path.resolve(directory), key + ".mp3");
  clips.set(key, { file, role, speaker, request, id });
  cues.push({ id, role, language: speaker.language, voiceId: speaker.voice, file, key });
}
if (issues.length) throw Error(issues.join("\n"));
if (!cues.length) throw Error("Empty recording script.");
const introductions = checkNarratorHandoffs(cues, narratorCopy);
// Only an uninterrupted exchange uses a multi-speaker recording.
// Selected alternate performances for takes that added a particle to the question.
const retakes = new Set([
  "19fde4fdfeeb13058878c7d4d1774d7647ae52bcc89797fcfa80ab231bf1e462",
  "5e297cee1e0f1cb624c759d0e74cf1efe4161d9ec7d9fea20ae34dea508ac8f2",
]);
function sceneTake(turns, id) {
  const inputs = turns.map(([role, text]) => ({text, voiceId: cast[role].voice}));
  const request = {inputs, languageCode: "ja", modelId: "eleven_v3", outputFormat: "mp3_44100_128"};
  const originalKey = createHash("sha256").update(JSON.stringify(request)).digest("hex");
  if (retakes.has(originalKey)) {
    request.seed = 207;
    inputs[0].text = inputs[0].text.replace("今どこ", "いまどこ");
  }
  if (selectedTakes.scenes.includes(originalKey)) {
    inputs[0].text = "……" + inputs[0].text;
    inputs.at(-1).text += "……。";
    request.seed = 725;
  }
  if (turns.some(([role]) => role === passRole)) request.seed = passSeed;
  const key = createHash("sha256").update(JSON.stringify(request)).digest("hex");
  const file = path.join(path.resolve(directory), key + ".mp3");
  clips.set(key, {file, request, id});
  return turns.map((_, part) => ({key, file, part}));
}
const isJapanese = cue => cue.language === "ja";
for (let i = 0; i < cues.length;) {
  const start = i++;
  if (!isJapanese(cues[start]) || cues[start].modelFiles) continue;
  while (i < cues.length && isJapanese(cues[i]) && !cues[i].modelFiles && cues[i].id.slice(0, -1) === cues[start].id.slice(0, -1)
    && cues[i].role !== cues[i - 1].role && !recordingBreaks.has(cues[i].id)) i++;
  const scene = cues.slice(start, i);
  if (scene.length < 2) continue;
  const takes = sceneTake(scene.map(c => [c.role, spokenReading(dialogueCopy.get(c.id))]), scene[0].id);
  scene.forEach((c, part) => Object.assign(c, takes[part]));
}

// Each drill must close within the same script group, before a new drill starts.
let openDrill;
for (const [index, cue] of cues.entries()) {
  const group = cue.id.slice(0, -1);
  if (openDrill && (group !== openDrill.group || breakdowns.has(cue.id))) {
    throw Error("Unfinished breakdown at " + openDrill.id);
  }
  if (breakdowns.has(cue.id)) openDrill = {id: cue.id, group, target: breakdowns.get(cue.id), role: cue.role};
  if (openDrill && cue.language === "ja" && cue.role !== openDrill.role) {
    if (!introductions.has(cue.id)) throw Error("Unannounced speaker change at " + cue.id);
    openDrill.role = cue.role;
  }
  if (!wholeWordPrompts.has(cue.id)) continue;
  const model = cues[index + 1];
  const echo = cues[index + 2];
  if (!openDrill || cue.role !== "Narrator" || model?.language !== "ja" || model.part !== undefined ||
      dialogueCopy.get(model.id) !== openDrill.target || model.id.slice(0, -1) !== group ||
      echo?.role !== "Learner" || echo.id.slice(0, -1) !== group || echo.seconds < 5) {
    throw Error("Whole-word prompt needs the complete target and a learner turn of at least five seconds at " + cue.id);
  }
  if (model.role !== openDrill.role && !introductions.has(model.id)) throw Error("Unannounced speaker change at " + model.id);
  openDrill = undefined;
}
if (openDrill) throw Error("Unfinished breakdown at " + openDrill.id);

const used = new Set();
for (const cue of cues) {
  if (cue.key) used.add(cue.key);
  for (const file of cue.modelFiles ?? []) used.add(path.basename(file, ".mp3"));
}
// Inspect the final request after context turns, pronunciation sources and
// retakes have been selected. Cache hits use the same validation as new takes.
for (const key of used) {
  if (!key) continue;
  const clip = clips.get(key);
  const { languageCode, inputs, text, voiceSettings } = clip.request;
  const intendedSpeed = clip.model ? 0.8 : clip.role === passRole ? retakePace : 1;
  if (voiceSettings?.speed !== undefined && voiceSettings.speed !== intendedSpeed) {
    throw Error("Record the line at its intended pace, at " + clip.id);
  }
  for (const turn of inputs ?? [{ text, voiceId: clip.speaker.voice }]) {
    checkVoice(turn.voiceId, languageCode, clip.id);
    const issue = spokenLanguageIssue(turn.text, languageCode, clip.role);
    if (issue) throw Error(clip.id + ": " + issue);
  }
}
if (saved) {
  if (saved.length !== cues.length) throw Error("Recording sequence mismatch: cue count.");
  for (const [i, cue] of cues.entries()) {
    // An older manifest may lack language metadata. Only accept it if its
    // voice-specific request hash, media path, role and exact edit still match.
    const old = { ...saved[i] };
    if (cue.file) {
      old.language ??= cue.language;
      old.voiceId ??= cue.voiceId;
    }
    if (!isDeepStrictEqual(old, cue)) throw Error("Recording sequence mismatch at " + cue.id);
  }
  process.stdout.write(JSON.stringify(cues));
} else {
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "sequence.json"), JSON.stringify(cues));
  const pending = [];
  for (const [key, clip] of clips) {
    if (!used.has(key)) continue;
    const cached = await stat(clip.file).catch(error => { if (error.code !== "ENOENT") throw error; });
    if (!cached?.size) pending.push(clip);
  }
  console.log(cues.length, "cues;", pending.length, "pending takes.");
  if (mode === "--generate") {
    const { ElevenLabsClient } = await import("@elevenlabs/elevenlabs-js");
    const client = new ElevenLabsClient();
    // Do not retry synthesis on an uncertain network result; the request may already be billed.
    const options = { maxRetries: 0, timeoutInSeconds: 90 };
    try {
      const subscription = await client.user.subscription.get();
      const models = await client.models.list();
      const estimate = pending.reduce((total, clip) => {
        const rate = models.find(model => model.modelId === clip.request.modelId)?.modelRates?.characterCostMultiplier;
        if (!(rate > 0)) throw Error("Model rate unavailable.");
        const text = clip.request.text ?? clip.request.inputs.map(turn => turn.text).join("");
        return total + Math.ceil(text.length * rate);
      }, 0);
      const remaining = subscription.characterLimit - subscription.characterCount;
      console.log("Estimated credits:", estimate, "available:", remaining);
      if (subscription.tier !== "free" || !(estimate <= remaining)) throw Error("Batch exceeds private free-trial scope.");
      for (const [index, clip] of pending.entries()) {
        let bytes;
        if (clip.request.inputs) {
          const take = await client.textToDialogue.convertWithTimestamps(clip.request, options);
          bytes = Buffer.from(take.audioBase64, "base64");
          const starts = clip.request.inputs.map((turn, i) =>
            take.voiceSegments.find(seg => seg.dialogueInputIndex === i && seg.voiceId === turn.voiceId)?.startTimeSeconds);
          if (starts.some((s, i) => !Number.isFinite(s) || (i && s <= starts[i - 1]))) throw Error("Missing dialogue timing at " + clip.id);
          starts[0] = 0;
          await writeFile(clip.file + ".json", JSON.stringify(starts));
          await writeFile(clip.file + ".alignment.json", JSON.stringify({turns: clip.request.inputs.map(t => t.text), segments: take.voiceSegments, alignment: take.alignment}));
        } else {
          const audio = await client.textToSpeech.convert(clip.speaker.voice, clip.request, options);
          bytes = Buffer.from(await new Response(audio).arrayBuffer());
        }
        if (!bytes.length) throw Error("Empty audio at " + clip.id);
        await writeFile(clip.file + ".part", bytes);
        await rename(clip.file + ".part", clip.file);
        if (index === 0 || (index + 1) % 20 === 0) console.log("Rendered", index + 1, "of", pending.length);
      }
      const final = await client.user.subscription.get();
      console.log("Credits remaining:", final.characterLimit - final.characterCount);
    } catch (error) {
      // Emit only the provider status and diagnostic message, never the request or auth headers.
      const detail = error.body?.detail;
      console.error(error.statusCode ?? "Error", detail?.status ?? "", detail?.message ?? (error.statusCode ? "Request failed" : error.message));
      process.exitCode = 1;
    }
  }
}
