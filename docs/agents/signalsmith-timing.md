# Signalsmith Stretch timing contract

Production reference for `signalsmith-stretch@1.3.2` in `frontend/app/lib/audio/`. Read this before inspecting the bundled worklet or changing Source Time reporting.

## Relevant files

- `frontend/app/lib/audio/safe-stretch-scheduler.ts` — serializes worklet schedules (#79) and owns acknowledgement timing.
- `frontend/app/lib/audio/signalsmith-engine.ts` — owns the AudioContext, PCM transfer, audible pause/stop timing, speed scheduling, and latency setup.
- `frontend/app/lib/audio/stretch-time-tracker.ts` — converts worklet time reports into audible Source Time with separate input/output latency handling.
- `frontend/app/lib/audio/compatibility-engine.ts` — selects the SoundTouchJS worklet fallback or pitch-preserved HTML media fallback.
- `frontend/app/lib/practice-transport.ts` — serializes transport operations, preserves session speed across fallback, and exposes the authoritative Source Time snapshot.
- `docs/research/stretch-engine-listening-spike.md` — original browser matrix and #77–#80 findings.

## Worklet time reports

The package is packed source; prefer this contract and the focused unit tests over re-reading `node_modules/signalsmith-stretch/SignalsmithStretch.mjs`.

- `schedule()` posts an immediate `['time', value]` calculated at context `currentTime` against the pre-change map. It is not an audible periodic report. `StretchTimeTracker.noteScheduleDispatched()` consumes one immediate report per dispatched schedule before the schedule acknowledgement resolves.
- Periodic processing posts `['time', value]` using `outputTime = currentTime + outputLatencySeconds`, then reports mapped source time plus the worklet input latency. Subtracting worklet input latency unscaled and `(engineOutputLatency + contextLatency) * rate` converts this to audible Source Time at every supported playback speed.
- `latency()` returns total worklet latency, not the input/output split. `signalsmith-stretch@1.3.2`'s default preset is symmetric (60 ms input + 60 ms output at 44.1 kHz), so the engine splits the reported total equally into separate tracker fields. Keep input latency unscaled and scale only output and context latency by rate; if the preset ever becomes asymmetric, expose the processor split instead of using the ratio.
- `StretchTimeTracker` rejects reports before the committed segment is audible, reports far from the current projection, and regressions beyond the tolerance. It extrapolates from the last accepted report or falls back to the committed segment projection.

## Scheduling and transport timing

- `SafeStretchScheduler` emits an inactive sentinel at output `-1`, keeps one pending future segment, and dispatches in intended output-time order once the guard passes. `committed` resolves only after the worklet schedule acknowledgement; rejected schedules reject `committed` and report through `onError`.
- Continuation commands omit explicit input except for seek/restart (and loop resume). Pause is `{ active: false }`, resume is `{ active: true }` (with explicit `input: frozenPosition` when a Loop Region is set), playback speed changes are `{ rate }`, and seek while paused includes explicit input and stays inactive.
- Loop Region wrap uses native worklet `loopStart` / `loopEnd` fields in input-buffer (Source Time) seconds. `signalsmith-engine.ts` passes explicit `loopStart`/`loopEnd` on every `schedule` request (`0`/`0` when loop is off) so inherited segment fields never leave a stale loop active. Pre-roll entries start at `preRollStartSeconds < loopStart` so audio plays straight into the loop and wraps only at `loopEnd`; `loopStart`/`loopEnd` are Source Time bounds, so Playback Speed changes never move loop bounds. During playback `setLoopRegion` enqueues explicit `input` anchored at the current audible source position (wrapped into the new loop span) together with the new loop fields so live span edits after wraps do not drift by loop cycles; `seek()` always schedules the exact requested input without loop folding, and `PracticeTransport` clears native loop bounds (`loopStart: 0, loopEnd: 0`) before seeking outside the loop and only applies native loop fields while an entry is active (playing Pre-roll or inside the loop). Minimum loop span `LOOP_MIN_SOURCE_SPAN_SECONDS` (`0.01` s, larger than one 128-sample quantum advance) is shared from `frontend/app/lib/loop-source-time.ts` across domain validation, engine, and tracker so smaller spans are disabled with a notice instead of running past `loopEnd` mid-quantum.
- `StretchTimeTracker` wraps segment projection into `[loopStart, loopEnd)` whenever unwrapped input time exceeds `loopEnd` (pre-roll below `loopStart` is never wrapped), aligns worklet reports modulo loop span (`alignToLoopCycle`) against a reference equal to the last accepted report extrapolated forward (falling back to unwrapped segment projection when no report has been accepted), applies both the `REPORT_PROJECTION_TOLERANCE_SECONDS` deviation check and the `REPORT_REGRESSION_TOLERANCE_SECONDS` regression check against that loop-aligned reference, and checks continuous rate changes against unwrapped projection so wrap crossings do not break rate interpolation. Engines without `setLoopRegion` (SoundTouch compatibility, HTML media) fall back to transport `tick()` wrap + queued `engine.seek(wrappedSeconds)`.
- The engine waits until a scheduled pause/stop output is audible (context output latency accounted) before freezing the position. Do not report a pause position merely because the command was dispatched.
- `AudioContext` setup failures clean up the context, graph, timer, and scheduler. The transport retries on the compatibility chain: the evaluated SoundTouchJS worklet when available, otherwise an HTML media element with pitch preservation forced on, both keeping the post-stretch insert point and downstream source gain/limiter hook. If neither path starts, the transport enters the unavailable state; no synthetic playhead runs.

## Verification pointers

- Scheduler ordering, continuation, acknowledgement, and failure: `frontend/tests/unit/safe-stretch-scheduler.test.ts`.
- Worklet report normalization and stale rejection: `frontend/tests/unit/stretch-time-tracker.test.ts` and `frontend/tests/unit/signalsmith-engine.test.ts`.
- Transport serialization, loading seeks, natural end, replay, and unavailable state: `frontend/tests/unit/practice-transport.test.ts`.
