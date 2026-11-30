# Review and production checklist

## Before spending credits

- [ ] Read the conversation aloud in role. Does each person know what the script assumes they know? Would these two people choose those words, in that register, at that moment? Revise lines that sound translated or exist only to demonstrate grammar.
- [ ] Follow the lesson by ear on the page. Check the welcome, every early pronunciation lead-in, contextual practice, delayed retrieval, role-play, full replay, next conversation and audible goodbye. Compare the prior preview with what this lesson actually teaches.
- [ ] Trace **every** breakdown from its first piece to the whole-target invitation, connected model and dedicated learner pause of at least five seconds. Allow more time when the target takes longer. Include endings and multiword chunks in the index. Trace every narrator promise about who speaks next and how many times the model plays.
- [ ] Check the spoken language and base voice cue by cue, including incidental names versus words being taught. Compare role-play directions with the actor who gives the sample answer. Check scene continuity and use standalone recordings for separate practice.
- [ ] Confirm cue IDs are unique, flashcard references resolve, and the Markdown and workbook agree on text, speakers, order, practice targets and pauses. Mark duration as estimated or pending until export. Record unresolved editorial questions by cue.

## Existing Japanese production path

The reference implementation is for Japanese N5 Lesson 1. It uses a fixed cast and lesson-specific take selections in the producer and assembler. The assembler also embeds the Lesson 1 title. Before recording another lesson, verify that its own cast, approved takes, lesson title, language, chapter headings and output paths are selected. The English course uses these teaching and voice rules and needs its own supported production configuration. A passing draft check alone does not establish correct export metadata or natural performance.

For a local, credit-free reference check, run from the project root with Node installed. Choose a fresh temporary cache directory so the reference plan cannot overwrite a working sequence. The ZIP includes the reference scripts and take selections for this check.

```sh
lesson_cache=$(mktemp -d)
node scripts/produce-japanese-lesson.mjs lessons/audio/ja/n5/01.md "$lesson_cache"
```

This writes `sequence.json` and reports the number of pending takes. It does not contact ElevenLabs. Keep or remove this temporary plan according to whether it is still needed. When changing audio tools in the project, run `node --test scripts/lesson-audio.test.mjs`.

For an explicitly requested private render, use the project’s producer and assembler once configured for that lesson. The producer’s `--generate` mode can **spend credits immediately** after checking the free tier and estimated remaining allowance. Use the project environment for credentials. Reuse the cache of matching complete takes. For a retake, identify the source take and every occurrence it serves before rebuilding. For a whole-character retake, compare the previous and proposed recording keys for every sound and every shared scene. Report which files actually exist. A new export alone says nothing about which voices were rerecorded. Retain prior reviewed versions. After a network failure with uncertain billing, check what completed before retrying. Assemble into a new chaptered MP3 and save measured cue times for the corresponding script and workbook.

## Before calling audio reviewed

1. Compare the manuscript with the rendered sequence. Verify the role, original voice ID, source take and timing of every cue. Check every speaker inside shared scenes against the reported voice assignment. Check the source and duration of every part, the connected target and the following learner silence. Confirm that the closing replay uses the original complete exchange.
2. Have a fluent listener play the **entire exported lesson at normal speed**. Follow the cue list, including repetitions. Listen for natural delivery, complete beginnings and endings, space to respond, appropriate register and clear character identity. Compare voices with reference performances whenever a character is named or sounds ambiguous. Play each separate card asset as delivered if card audio is included.
3. For a suspected defect, record time, cue, expected speaker or sound, and what was heard. Listen to the complete source take and the same moment in the export. Retake a bad performance, repair an assembly error, or correct a script or casting mismatch at its source. Recheck every reuse, the neighboring handoffs and the revised export. A correct ID or plausible transcript can coexist with a confusing performance.
4. Hand over the chaptered audio, matching timed Markdown and workbook, and findings. Record the version and checks actually performed. Waveform, timing and transcript checks go in the technical column. Name the listener or listening method and coverage in the listening column. If nobody has listened, write **Listening pending**. An unresolved clipped syllable, unclear cast change or missing learner turn keeps the affected audio open for repair.

| Version / time / cue | Expected speaker and action | Technical check and result | Listening check and result | Fix / recheck / status |
|---|---|---|---|---|
| [Version and measured location] | [Actor, target or silence] | [Evidence inspected] | [Who listened, what they heard] | [Open, corrected or accepted] |

For a draft-only handoff, return the complete manuscript and workbook, the short continuity handoff, and a sentence giving draft checks, open issues and recording status. Label a private listening trial as such. Publication is a separate owner decision.
