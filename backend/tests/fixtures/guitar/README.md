# Real-guitar audio fixtures

This directory is a neutral real-guitar audio/DSP/verification test corpus. The four
tracked clips are original or permissively licensed recordings that let tests cover clean
and high-gain distorted guitar material without adding new code or network access. They are
not a transcription-accuracy harness and are not tied to any removed product feature.

## Bundled fixtures

| Clip id | File | Source and attribution | License |
| --- | --- | --- | --- |
| `clean-minor-riff` | `clean-minor-riff.wav` | craqs, `cl_min_a1.wav`, <https://freesound.org/people/craqs/sounds/78424/> | `CC0-1.0` |
| `clean-e-major-chords` | `clean-e-major-chords.wav` | Vrezerino, `gtr_clean_545`, <https://freesound.org/people/Vrezerino/sounds/490955/> | `CC0-1.0` |
| `distorted-simple-riff` | `distorted-simple-riff.wav` | ChristianDKnight, `Simple guitar riff + distortion + reverb`, <https://freesound.org/people/ChristianDKnight/sounds/773289/> | `CC0-1.0` |
| `distorted-stoner-riff` | `distorted-stoner-riff.wav` | spanak, `Stoner Riff`, <https://freesound.org/people/spanak/sounds/254891/> | `CC0-1.0` |

The two clean clips were converted to mono 16-bit PCM 44.1 kHz WAVs (the first from 32-bit
float, the second from stereo); the distorted clips were already mono 16-bit PCM 44.1 kHz
WAVs and are unchanged.

## Licensing and attribution

Every WAV in this corpus must be:

- mono (`1` channel);
- `44.1 kHz` sample rate;
- 16-bit PCM.

Only add recordings you created or otherwise have the explicit right to redistribute. Keep
the attribution and license in this README for every clip. Do not add unlicensed
recordings, commercial music, or material whose license forbids redistribution. Keep
attribution with the audio; removing or replacing a clip should also remove its row here.
