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
- Continuation commands omit explicit input except for seek/restart. Pause is `{ active: false }`, resume is `{ active: true }`, playback speed changes are `{ rate }`, and seek while paused includes explicit input and stays inactive.
- The engine waits until a scheduled pause/stop output is audible (context output latency accounted) before freezing the position. Do not report a pause position merely because the command was dispatched.
- `AudioContext` setup failures clean up the context, graph, timer, and scheduler. The transport retries on the compatibility chain: the evaluated SoundTouchJS worklet when available, otherwise an HTML media element with pitch preservation forced on, both keeping the post-stretch insert point and downstream source gain/limiter hook. If neither path starts, the transport enters the unavailable state; no synthetic playhead runs.

## Verification pointers

- Scheduler ordering, continuation, acknowledgement, and failure: `frontend/tests/unit/safe-stretch-scheduler.test.ts`.
- Worklet report normalization and stale rejection: `frontend/tests/unit/stretch-time-tracker.test.ts` and `frontend/tests/unit/signalsmith-engine.test.ts`.
- Transport serialization, loading seeks, natural end, replay, and unavailable state: `frontend/tests/unit/practice-transport.test.ts`.
