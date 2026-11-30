import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkVoice, spokenLanguageIssue } from "./lesson-voices.mjs";

const producer = fileURLToPath(new URL("./produce-japanese-lesson.mjs", import.meta.url));
const assembler = fileURLToPath(new URL("./assemble-japanese-lesson.py", import.meta.url));

function lesson(t, lines) {
  const root = mkdtempSync(path.join(tmpdir(), "lesson-audio-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, "lesson.md");
  writeFileSync(script, ["## Recording script", "### 01 · Call · 00:00–01:00", ...lines, "## Companion flashcards"].join("\n"));
  const plan = spawnSync(process.execPath, [producer, script, root], {encoding: "utf8"});
  return {root, script, plan, sequence: path.join(root, "sequence.json")};
}

for (const [role, text] of [
  ["Narrator", "Repeat し."], ["Narrator", "Listen to moshi moshi."],
  ["Narrator", "Aki asks, ‘ima doko?’"], ["Narrator", "Repeat “sushi” after me."],
  ["Narrator", "Say “sushi” in Japanese."],
  ["Narrator", "Here’s how to pronounce Shinjuku."],
  ["Aki", "Hello!"], ["Yui", "今どこ？ Say it."],
]) {
  test(`blocks ${role} reading ${text}`, t => {
    const {plan} = lesson(t, [`- \`01.01a\` **${role}** · ${text}`]);
    assert.notEqual(plan.status, 0);
    assert.match(plan.stderr, /01\.01a/);
  });
}

test("the English narrator can name characters, places and food while setting the scene", t => {
  const {plan, sequence} = lesson(t, [
    "- `01.01a` **Narrator** · Aki and Yui meet at Shinjuku Station for sushi. *[Cast context.]*",
    "- `01.01b` **Narrator** · Listen to the word Aki uses. Then repeat after Yui. *[Models 01.01x Yui.]*",
    "- `01.01x` **Yui** · 今。",
    "- `01.01c` **Narrator** · Repeat Aki’s question when you hear it. *[Models 01.01y Aki.]*",
    "- `01.01y` **Aki** · 今どこ？",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  assert.ok(JSON.parse(readFileSync(sequence)).filter(c => c.role === "Narrator").every(c => c.voiceId === "JBFqnCBsd6RMkjVDRZzb"));
  assert.ok(spokenLanguageIssue("Aki and Yui meet at Shinjuku Station for sushi. *[Cast context.]*", "en", "Character"));
});

test("checks spoken copy only and keeps approved voices on a standalone reply and a single sound", t => {
  const {plan, sequence} = lesson(t, [
    "- `01.01a` **Narrator** · Listen to the question. *[今どこ？]*",
    "- `01.01b` **Aki** · 今どこ？ *[Where are you?]*",
    "- `01.01c` **Yui** · し。 *[Pronunciation model.]*",
    "- `01.01d` **Learner** · *[5 seconds of silence]*",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  const cues = JSON.parse(readFileSync(sequence));
  assert.deepEqual(cues.slice(0, 3).map(c => [c.language, c.voiceId]), [
    ["en", "JBFqnCBsd6RMkjVDRZzb"], ["ja", "KI890pimRKeQugcUfTAh"], ["ja", "eEkymXVx4lT1w0sU1D52"],
  ]);
  assert.equal(cues[1].part, undefined);
  assert.equal(cues[2].modelFiles.length, 1);
  assert.ok(!("slice" in cues[2]) && !("part" in cues[2]));
  assert.equal(cues[3].seconds, 5);
});

test("an isolated practice turn never borrows a timestamp from a call, even for identical words", t => {
  const {plan, sequence} = lesson(t, [
    "- `01.01a` **Aki** · 今どこ？",
    "- `01.01b` **Yui** · 駅に着いたよ。",
    "- `01.01c` **Aki** · 東口にいるよ。",
    "- `01.02a` **Narrator** · Listen to her reply.",
    "- `01.02b` **Yui** · 駅に着いたよ。",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  const cues = JSON.parse(readFileSync(sequence));
  assert.deepEqual(cues.slice(0, 3).map(c => c.part), [0, 1, 2]);
  assert.notEqual(cues[4].file, cues[1].file);
  assert.equal(cues[4].part, undefined);
});

test("a recording break starts a fresh whole performance inside a role-play", t => {
  const {plan, sequence} = lesson(t, [
    "- `01.01a` **Aki** · 今どこ？",
    "- `01.01b` **Yui** · 駅に着いたよ。",
    "- `01.01c` **Aki** · 東口にいるよ。 *[Start a new recording.]*",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  const [first, second, third] = JSON.parse(readFileSync(sequence));
  assert.equal(first.file, second.file);
  assert.notEqual(first.file, third.file);
  assert.equal(third.part, undefined);
});

test("post-speech noise can only be muted inside confirmed quiet, preserving the full utterance", () => {
  const result = spawnSync("python3", ["-c", `
import array, runpy, sys
m = runpy.run_path(sys.argv[1])
mute, rate = m["mute_after_release"], m["RATE"]
pcm = array.array("h", [8000] * rate + [0] * rate + [5000] * rate).tobytes()
clean = mute(pcm, 1.5)
assert clean[:rate * 2] == pcm[:rate * 2] and len(clean) == len(pcm)
assert not any(clean[rate * 2:])
try:
    mute(pcm, 0.7)
except ValueError:
    pass
else:
    raise AssertionError("Accepted an edit inside speech")
`, assembler], {encoding: "utf8"});
  assert.equal(result.status, 0, result.stderr);
});

test("a narrator naming Yui must lead to Yui even across a learner pause", t => {
  const {plan} = lesson(t, [
    "- `01.01a` **Narrator** · Copy the way Yui asks. *[Models 01.01c Yui.]*",
    "- `01.01b` **Learner** · *[5 seconds of silence]*",
    "- `01.01c` **Aki** · どこ？",
  ]);
  assert.notEqual(plan.status, 0);
  assert.match(plan.stderr, /01.01a.*Yui.*01.01c/);
});

test("a stale handoff annotation cannot contradict the spoken name", t => {
  const {plan} = lesson(t, [
    "- `01.01a` **Narrator** · Now Yui. *[Models 01.01b Aki.]*",
    "- `01.01b` **Aki** · どこ？",
  ]);
  assert.notEqual(plan.status, 0);
  assert.match(plan.stderr, /01.01a.*Yui/);
});

test("a pronunciation coach cannot switch character midway without a named handoff", t => {
  const {plan} = lesson(t, [
    "- `01.01a` **Yui** · ど・こ。 *[Build to どこ？]*",
    "- `01.01b` **Narrator** · Say the whole word. *[Whole-word prompt.]*",
    "- `01.01c` **Aki** · どこ？",
    "- `01.01d` **Learner** · *[5 seconds of silence]*",
  ]);
  assert.notEqual(plan.status, 0);
  assert.match(plan.stderr, /speaker.*01.01c/i);
});

test("a cached dialogue segment must belong to its assigned character", t => {
  const {root, script, sequence} = lesson(t, [
    "- `01.01a` **Aki** · 今どこ？",
    "- `01.01b` **Yui** · 駅に着いたよ。",
  ]);
  const [a,b] = JSON.parse(readFileSync(sequence));
  const tone=spawnSync("ffmpeg",["-v","error","-f","lavfi","-i","sine=duration=2",a.file]);
  assert.equal(tone.status,0);
  writeFileSync(a.file+".json","[0,1]");
  writeFileSync(a.file+".alignment.json",JSON.stringify({segments:[
    {dialogueInputIndex:0,voiceId:b.voiceId}, {dialogueInputIndex:1,voiceId:a.voiceId}
  ]}));
  const render=spawnSync("python3",[assembler,script,sequence,path.join(root,"audio.mp3")],{encoding:"utf8"});
  assert.notEqual(render.status,0);
  assert.match(render.stderr,/character.*01.01a/i);
});

test("assembly rejects a substituted recording even if its cue ID matches", t => {
  const {plan, root, script, sequence} = lesson(t, ["- `01.01a` **Aki** · 今どこ？"]);
  assert.equal(plan.status, 0, plan.stderr);
  const cues = JSON.parse(readFileSync(sequence));
  cues[0].file = path.join(root, "old-english-base-take.mp3");
  writeFileSync(sequence, JSON.stringify(cues));
  const result = spawnSync("python3", [assembler, script, sequence, path.join(root, "lesson.mp3")], {encoding:"utf8"});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /sequence mismatch.*01\.01a/i);
});

for (const [label, start, ending] of [
  ["unlabelled segmented sounds", "ど・こ。", []],
  ["only a turn for the pieces", "ど・こ。 *[Build to どこ？]*", []],
  ["a different word", "ど・こ。 *[Build to どこ？]*", ["今。", "6"]],
  ["a short transition", "ど・こ。 *[Build to どこ？]*", ["どこ？", "1"]],
  ["an ending practised without the whole phrase", "てるね。 *[Build to 待ってるね。]*", []],
]) {
  test("rejects incomplete whole-word practice: " + label, t => {
    const lines = ["- `01.01a` **Yui** · " + start, "- `01.01b` **Learner** · *[4 seconds of silence]*"];
    if (ending.length) lines.push("- `01.01c` **Narrator** · Say the whole word aloud. *[Whole-word prompt.]*",
      "- `01.01d` **Yui** · " + ending[0], "- `01.01e` **Learner** · *[" + ending[1] + " seconds of silence]*");
    const {plan} = lesson(t, lines);
    assert.notEqual(plan.status, 0);
    assert.match(plan.stderr, /breakdown|whole-word/i);
  });
}

test("pronunciation models play complete takes with space between sounds", t => {
  const {plan, root, script, sequence} = lesson(t, [
    "- `01.01a` **Yui** · ど・こ。 *[Build to どこ？]*",
    "- `01.01x` **Narrator** · Say the whole word aloud. *[Whole-word prompt.]*",
    "- `01.01b` **Yui** · どこ？ *[Pronunciation model. Play twice.]*",
    "- `01.01c` **Learner** · *[5 seconds of silence]*",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  const [beats, prompt, question] = JSON.parse(readFileSync(sequence));
  assert.equal(new Set(beats.modelFiles).size, 2);
  assert.equal(question.modelFiles.length, 2);
  assert.equal(question.modelFiles[0], question.modelFiles[1]);
  assert.equal(question.part, undefined);
  for (const file of new Set([...beats.modelFiles, prompt.file, ...question.modelFiles])) {
    const tone = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=duration=1", file]);
    assert.equal(tone.status, 0, tone.stderr.toString());
  }
  const times = path.join(root, "times.json");
  const render = spawnSync("python3", [assembler, script, sequence, path.join(root, "lesson.mp3"), "--timings", times], {encoding: "utf8"});
  assert.equal(render.status, 0, render.stderr);
  for (const c of JSON.parse(readFileSync(times)).filter(c => [beats.id, question.id].includes(c.id))) assert.ok(c.voiceEnd - c.start >= 2.99);
});

test("a multilingual model cannot make an English-base or unregistered voice a Japanese voice", () => {
  for (const voice of ["JBFqnCBsd6RMkjVDRZzb", "Xb7hH8MSUJpSbSDYk0k2", "new-unverified-voice"]) {
    assert.throws(() => checkVoice(voice, "ja", "01.01a"), /approved ja-base voice/);
  }
  assert.throws(() => checkVoice("KI890pimRKeQugcUfTAh", "en", "01.01a"), /approved en-base voice/);
});

test("assembly keeps recorded duration in both languages and adds the requested learner pause", t => {
  const {plan, root, script, sequence} = lesson(t, [
    "- `01.01a` **Narrator** · Listen.",
    "- `01.01b` **Aki** · こんにちは。",
    "- `01.01c` **Learner** · *[3 seconds of silence]*",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  const cues = JSON.parse(readFileSync(sequence));
  for (const c of cues.slice(0, 2)) {
    const tone = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=duration=1", c.file]);
    assert.equal(tone.status, 0, tone.stderr.toString());
  }
  const times = path.join(root, "times.json");
  const render = spawnSync("python3", [assembler, script, sequence, path.join(root, "lesson.mp3"), "--timings", times], {encoding:"utf8"});
  assert.equal(render.status, 0, render.stderr);
  const measured = JSON.parse(readFileSync(times));
  for (const c of measured.slice(0, 2)) assert.ok(Math.abs(c.voiceEnd - c.start - 1) < 0.001);
  assert.equal(measured[2].duration, 3);
});

test("a requested Yui recording pass replaces all of her sources and preserves intact scenes", t => {
  const {root, script, plan, sequence} = lesson(t, [
    "- `01.01a` **Aki** · もしもし。",
    "- `01.01b` **Yui** · 今どこ？",
    "- `01.02a` **Aki** · 今どこ？",
    "- `01.03a` **Yui** · 着いたよ。そっちは？",
    "- `01.04a` **Yui** · ど・こ。 *[Build to どこ？]*",
    "- `01.04b` **Narrator** · Now try the whole question. *[Whole-word prompt.]*",
    "- `01.04c` **Yui** · どこ？ *[Pronunciation model. Play twice.]*",
    "- `01.04d` **Learner** · *[6 seconds of silence]*",
  ]);
  assert.equal(plan.status, 0, plan.stderr);
  const before = JSON.parse(readFileSync(sequence));
  writeFileSync(script, "- **Recording pass** — Yui / 901\n\n" + readFileSync(script, "utf8"));
  const revised = spawnSync(process.execPath, [producer, script, root], {encoding: "utf8"});
  assert.equal(revised.status, 0, revised.stderr);
  const after = JSON.parse(readFileSync(sequence));
  const files = cue => cue.modelFiles ?? [cue.file];
  for (const i of [0, 1, 3, 4, 6]) {
    assert.ok(files(after[i]).every(file => !files(before[i]).includes(file)), after[i].id);
    assert.equal(after[i].voiceId, before[i].voiceId);
  }
  assert.equal(after[0].file, after[1].file);
  for (const i of [2, 5, 7]) assert.deepEqual(after[i], before[i]);
});
