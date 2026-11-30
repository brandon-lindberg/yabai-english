# Repository working rules

## Performance is a release requirement

- Read and follow [the performance policy](docs/performance-policy.md) when planning, implementing, reviewing, or preparing a release.
- Optimize the design and data access before implementation, then measure the affected paths before calling a change ready. Correctness tests alone do not establish performance or capacity.
- Keep request work, payloads, database reads, concurrency, and caches bounded as content and learner history grow. Preserve the existing learning admission, pool, transaction, and retry safeguards.
- Include the relevant performance evidence and its limits in the handoff. Distinguish locally verified, ready for controlled deployment validation, and verified under deployment constraints. Never label an unmeasured capacity claim as passed.
- Scale verification to the change. Documentation-only work does not require an application benchmark; say that no runtime behavior changed. Follow the policy's release checklist for changes affecting runtime work.

## Implementation and ownership

- Follow TDD red → green for behavior changes and performance regressions. Refactor while green; reuse shared behavior instead of duplicating implementations.
- Keep English and Japanese learning progress independent. Shared infrastructure must preserve each language's grading, progression, and authorization rules.
- Use Impeccable for UI/design work and preserve the established interface unless the user approves an extension or replacement.
- Brandon owns staging, commits, pushes, and deployment unless explicitly delegated in the conversation.

## Language lesson audio

- Start new lessons with the [audio lesson authoring kit](lessons/audio/authoring-kit/START-HERE.md). It includes the manuscript template, review checklist and a prompt for handing one lesson to another model.
- In both courses, use a Japanese-base voice for Japanese and an English-base voice for English. This includes dialogue, quoted examples, pronunciation models, individual sounds, flashcard audio, reviews, and previews. Register voices by their original recording or design language.
- The English narrator may mention Japanese character names, place names, and foods as part of ordinary English narration. For example, “Aki and Yui meet at Shinjuku Station for sushi.” Limit the exception to these three categories. When a name or food itself is the Japanese example the learner hears or repeats, give that example to a Japanese-base voice.
- Use ordinary English spellings for those narrator references. Keep other romanizations and translations in silent review notes. During authoring, register new references and romanized teaching terms separately in `scripts/lesson-voices.mjs`. Review each use in context.
- Record dialogue at the pace two people would use in that situation. Play each uninterrupted dialogue recording from beginning to end. Generate a complete Japanese-base conversational take for any turn played on its own, even if the same words occur in the opening call. This applies to questions, answers, role-play, review and flashcard examples. Let pauses give the learner time to respond. Model pronunciation deliberately, then return to the connected word or phrase. Preserve the performance's timing through assembly.
- For pronunciation, record each sound, word part, or standalone question as a complete teaching take, with its own onset and ending. Mark these cues with `*[Pronunciation model.]*`. Use `*[Pronunciation model. Play twice.]*` when the learner should hear two examples before echoing. In a breakdown such as ど・こ, each side of the dot gets its own recording. Keep every speaker handoff within the intact scene. A timestamp may label a turn inside a playing scene but must never select a fragment for separate playback.
- In both courses, finish every pronunciation breakdown by inviting the learner to say the complete word or phrase, playing it connected in a target-language voice, then leaving a dedicated silent turn before recall questions or a new situation. Allow at least five seconds, and more for a longer phrase. Apply this to separately spoken syllables, endings, and phrase chunks. In Japanese manuscripts put `*[Build to どこ？]*` (using the exact target text) on the first piece and `*[Whole-word prompt.]*` on the spoken invitation directly before the whole model. Verify the model and its response time in the exported audio.
- Before asking a learner to produce an expression with a newly introduced meaningful ending, explain its role in context, model it independently and in the connected expression, and leave a learner turn. For a whole-character retake, compare every selected source with the previous version, including all parts and shared scenes. Distinguish recorded, queued, and listening-reviewed takes.
- Keep a fixed voice ID and a reference recording for each named character across lessons. When the narrator identifies a speaker, bind the named model or role-play response to its script cue with `*[Models 02.01h Yui.]*`. Mark a purely incidental name with `*[Cast context.]*`. Keep one coach from the first sound through the complete word unless the narrator explicitly introduces the handoff. Verify the actual audio against the cast references, including every turn in a shared recording, reviews, previews, and flashcard audio. Retake a confusing voice even if the requested voice ID is correct.
- Review the finished audio at normal playback speed for phrasing, pitch, turn-taking, and word endings. Retake any line that sounds rushed, dragged out, stiff, or clipped. Check every Japanese cue in the exported lesson, including repetitions and the final preview. Record which checks compared the waveform or transcript and which used a listening review. Judge natural delivery by listening.
- For Japanese lessons use `scripts/produce-japanese-lesson.mjs` and `scripts/assemble-japanese-lesson.py`. Both check the voice and language before audio is used. Carry the same checks into future producers for either course.
- The production manuscript for Japanese N5 Lesson 1 is [Which exit are you at?](lessons/audio/ja/n5/01.md). Versioned review files under `outputs/` describe their respective recordings. Run `node --test scripts/lesson-audio.test.mjs` when changing the audio tools.

## Process cleanup

- Record session IDs/PIDs and children for task-owned servers, test runners, watchers, and background work.
- Stop them when no longer needed, including after failure or cancellation. Prefer graceful shutdown and terminate only recorded task-owned children if necessary.
- Before handoff, verify owned processes have exited and their ports and task-specific automation resources are released. Never stop unrelated or user-started processes.
- Leave a process running only at the user's explicit request; state what remains running and how to stop it.
