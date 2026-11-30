"""Assemble the cached speech and learner pauses into a chaptered private review MP3."""

import argparse
import itertools
import json
import re
import subprocess
import tempfile
import wave
from pathlib import Path


RATE = 44100


def mute_after_release(data, seconds):
    """Remove a reviewed post-speech burst only after a quiet guard interval."""
    sample = round(seconds * RATE)
    guard = round(0.12 * RATE)
    pcm = memoryview(data).cast("h")
    if (sample < guard or sample + guard >= len(pcm) or
            max(map(abs, pcm[sample - guard:sample + guard])) > 800):
        raise ValueError("Post-speech edit falls outside confirmed quiet.")
    return data[:2 * sample] + bytes(len(data) - 2 * sample)


def consecutive(left, right):
    return (left is not None and right is not None and "part" in left
            and left["id"].split(".")[0] == right["id"].split(".")[0]
            and right.get("file") == left["file"] and right.get("part") == left["part"] + 1)


def decode(file):
    return subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", file, "-ac", "1", "-ar",
        str(RATE), "-f", "s16le", "-",
    ])


def assemble(args):
    script = args.markdown.read_text()
    titles = dict(re.findall(r"^### (\d+) · (.+?)(?: · \d+:\d{2}–\d+:\d{2})?$", script, re.M))
    if not titles:
        raise ValueError("Recording script is missing chapter titles.")
    producer = Path(__file__).with_name("produce-japanese-lesson.mjs")
    cues = json.loads(subprocess.check_output([
        "node", str(producer), str(args.markdown), str(args.sequence), "--verify-sequence",
    ]))
    takes = Path(__file__).resolve().parents[1] / "lessons/audio/ja/n5/01-takes.json"
    noise_edits = json.loads(takes.read_text())["muteAfterRelease"]
    audio = {}
    segments = {}
    scene_voices = {}
    for cue in cues:
        for file in cue.get("modelFiles", [cue.get("file")]):
            if file and file not in audio:
                audio[file] = decode(file)
                end = noise_edits.get(Path(file).stem)
                if end is not None:
                    audio[file] = mute_after_release(audio[file], end)
                if len(audio[file]) < RATE // 10:
                    raise ValueError(f"Empty or unexpectedly short take at {cue['id']}.")
        if "part" in cue and cue["file"] not in segments:
            file = cue["file"]
            starts = json.loads(Path(file + ".json").read_text())
            boundaries = [round(t * RATE) * 2 for t in starts] + [len(audio[file])]
            if boundaries[0] != 0 or any(b <= a for a, b in itertools.pairwise(boundaries)):
                raise ValueError(f"Invalid scene boundaries at {cue['id']}.")
            segments[file] = boundaries
            reported = json.loads(Path(file + ".alignment.json").read_text())["segments"]
            scene_voices[file] = {(s["dialogueInputIndex"], s["voiceId"]) for s in reported}
        if "part" in cue:
            identities = {voice for part, voice in scene_voices[cue["file"]] if part == cue["part"]}
            if identities != {cue["voiceId"]}:
                raise ValueError(f"Scene character mismatch at {cue['id']}.")
    chapters = []
    timings = []
    cursor = 0
    with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
        directory = Path(tmp)
        wav = directory / "lesson.wav"
        with wave.open(str(wav), "wb") as output:
            output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            for index, cue in enumerate(cues):
                section = cue["id"].split(".")[0]
                if not chapters or chapters[-1][0] != section:
                    chapters.append((section, cursor))
                following = cues[index + 1] if index + 1 < len(cues) else None
                start = cursor
                if "file" not in cue:
                    data = bytes(2 * RATE * cue["seconds"])
                    gap = 0
                else:
                    data = audio[cue["file"]]
                    if "modelFiles" in cue:
                        separation = bytes(2 * RATE)  # One second between complete teaching takes.
                        data = separation.join(audio[file] for file in cue["modelFiles"])
                    if "part" in cue:
                        bounds = segments[cue["file"]]
                        part = cue["part"]
                        previous = cues[index - 1] if index else None
                        if ((part > 0 and not consecutive(previous, cue)) or
                                (part + 2 < len(bounds) and not consecutive(cue, following))):
                            raise ValueError(f"Truncated dialogue scene at {cue['id']}.")
                        data = data[bounds[part]:bounds[part + 1]]
                    if following is None:
                        gap = 2.5
                    elif following["id"].split(".")[0] != section:
                        gap = 1.4
                    elif consecutive(cue, following):
                        gap = 0  # The full dialogue already contains the actors' breaths and replies.
                    elif "seconds" in following:
                        gap = 0.15
                    elif cue["role"] == "Narrator" or following["role"] == "Narrator":
                        gap = 0.9
                    else:
                        gap = 0.75
                output.writeframesraw(data)
                pad = round(gap * RATE)
                output.writeframesraw(bytes(2 * pad))
                cursor += len(data) // 2 + pad
                timings.append({"id": cue["id"], "start": start / RATE, "duration": (cursor - start) / RATE,
                                "voiceEnd": (cursor - pad) / RATE})
        metadata = [";FFMETADATA1", "title=Japanese N5 Lesson 1 — Which exit are you at?",
                    "comment=Private listening trial · ElevenLabs free plan"]
        for (section, start), (_, end) in itertools.pairwise(chapters + [(None, cursor)]):
            metadata.extend(["[CHAPTER]", f"TIMEBASE=1/{RATE}", f"START={start}",
                             f"END={end}", f"title={titles[section]}"])
        meta = directory / "chapters.txt"
        meta.write_text("\n".join(metadata) + "\n")
        encoded = directory / "lesson.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-i", str(wav), "-f", "ffmetadata", "-i",
                        str(meta), "-map", "0:a", "-map_metadata", "1", "-map_chapters", "1",
                        "-acodec", "libmp3lame", "-b:a", "96k", str(encoded)], check=True)
        encoded.replace(args.output)
    if args.timings:
        args.timings.write_text(json.dumps(timings))
    print(f"{cursor / RATE:.2f}s, {len(chapters)} chapters, ending tail 2.5s.")



if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("markdown", type=Path)
    parser.add_argument("sequence", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--timings", type=Path, help="Save measured cue starts and durations for the review script.")
    assemble(parser.parse_args())
