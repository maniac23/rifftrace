from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 44_100
START_OFFSET_SECONDS = 0.4
WRITTEN_BPM = 100.0
TEMPO_MISMATCH = 1.03
PERFORMED_BPM = WRITTEN_BPM / TEMPO_MISMATCH
BEAT_SECONDS = 60.0 / PERFORMED_BPM
MEASURE_SECONDS = 4 * BEAT_SECONDS
MEASURE_COUNT = 8
TOTAL_SECONDS = START_OFFSET_SECONDS + MEASURE_COUNT * MEASURE_SECONDS
BEATS_PER_MEASURE = 4
OPEN_STRING_PITCHES = {6: 40, 5: 45, 4: 50, 3: 55, 2: 59, 1: 64}
RHYTHM_CHORDS = [
    [(6, 0), (5, 2), (4, 2)],
    [(6, 3), (5, 2), (4, 0)],
    [(6, 5), (5, 7), (4, 7)],
    [(5, 3), (4, 2), (3, 0)],
    [(6, 0), (5, 2), (4, 2)],
    [(6, 3), (5, 2), (4, 0)],
    [(6, 5), (5, 7), (4, 7)],
    [(6, 0), (5, 2), (4, 2)],
]
OUTPUT = Path(__file__).resolve().parent / 'practice-journey-audio.wav'


def midi_to_frequency(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def pluck(frequency: float, duration: float, amplitude: float, seed: int) -> list[float]:
    rng = random.Random(seed)
    period = max(2, round(SAMPLE_RATE / frequency))
    delay = [rng.uniform(-1.0, 1.0) for _ in range(period)]
    sample_count = round(duration * SAMPLE_RATE)
    fade_samples = min(sample_count, round(0.05 * SAMPLE_RATE))
    samples: list[float] = []
    index = 0
    decay = 0.9965
    for sample_index in range(sample_count):
        current = delay[index]
        next_index = (index + 1) % period
        delay[index] = decay * 0.5 * (current + delay[next_index])
        gain = amplitude
        if sample_index > sample_count - fade_samples:
            gain *= (sample_count - sample_index) / fade_samples
        samples.append(current * gain)
        index = next_index
    return samples


def build_audio() -> list[float]:
    total_samples = round(TOTAL_SECONDS * SAMPLE_RATE)
    mix = [0.0] * total_samples
    for measure_index in range(MEASURE_COUNT):
        chord = RHYTHM_CHORDS[measure_index]
        for beat_index in range(BEATS_PER_MEASURE):
            event_seconds = (
                START_OFFSET_SECONDS
                + measure_index * MEASURE_SECONDS
                + beat_index * BEAT_SECONDS
            )
            start_sample = round(event_seconds * SAMPLE_RATE)
            beat_gain = 0.95 if beat_index == 0 else 0.72
            for string_index, (string, fret) in enumerate(chord):
                frequency = midi_to_frequency(OPEN_STRING_PITCHES[string] + fret)
                strum_samples = round(string_index * 0.012 * SAMPLE_RATE)
                note = pluck(
                    frequency,
                    BEAT_SECONDS * 0.92,
                    beat_gain * 0.42,
                    seed=measure_index * 1000 + beat_index * 10 + string_index,
                )
                offset = start_sample + strum_samples
                for index, value in enumerate(note):
                    target = offset + index
                    if target >= total_samples:
                        break
                    mix[target] += value
    peak = max(abs(value) for value in mix)
    scale = 0.84 / peak if peak > 0 else 1.0
    return [max(-1.0, min(1.0, value * scale)) for value in mix]


def main() -> None:
    samples = build_audio()
    pcm = b''.join(
        struct.pack('<h', max(-32767, min(32767, round(value * 32767)))) for value in samples
    )
    with wave.open(str(OUTPUT), 'wb') as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(SAMPLE_RATE)
        audio.writeframes(pcm)
    print(
        f'{OUTPUT} ({TOTAL_SECONDS:.3f}s, offset {START_OFFSET_SECONDS}s, '
        f'clock {PERFORMED_BPM:.3f} BPM)'
    )


if __name__ == '__main__':
    main()
