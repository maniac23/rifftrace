import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const alphaTab = await import(
  pathToFileURL(
    join(scriptDir, '../../../node_modules/@coderline/alphatab/dist/alphaTab.core.mjs'),
  ).href
)
const rawDirectory = join(tmpdir(), 'rifftrace-gp-fixtures-raw')
fs.mkdirSync(rawDirectory, { recursive: true })

const overLimitBars = Array.from({ length: 10 }, (_, index) => {
  const bar = '0.6.4 2.5.4 2.4.4 0.3.4'
  if (index === 0) return `\\ro\n${bar}`
  if (index === 9) return `\\rc 1000\n${bar}`
  return bar
})
const overLimitTex = `\\title "Over Limit GP8"
\\tempo (120)
\\ts (4 4)
\\track "Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
${overLimitBars.join('\n|\n')}
`

const practiceJourneyRhythmBars = [
  '(0.6 2.5 2.4)',
  '(3.6 2.5 0.4)',
  '(5.6 7.5 7.4)',
  '(3.5 2.4 0.3)',
  '(0.6 2.5 2.4)',
  '(3.6 2.5 0.4)',
  '(5.6 7.5 7.4)',
  '(0.6 2.5 2.4)',
].map((chord) => `${chord}.4 ${chord}.4 ${chord}.4 ${chord}.4`)

const practiceJourneyTex = `\\title "Practice Journey"
\\tempo (100)
\\ts (4 4)
\\track "Lead Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
${Array.from({ length: 8 }, (_, index) => {
  const notes = ['0.6.4 2.6.4 4.6.4 2.6.4', '3.6.4 5.6.4 7.6.4 5.6.4']
  return notes[index % notes.length]
}).join('\n|\n')}
\\track "Rhythm Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
${practiceJourneyRhythmBars.join('\n|\n')}
\\track "Bass"
\\staff {tabs}
\\tuning (G2 D2 A1 E1)
\\voice
${Array.from({ length: 8 }, () => '0.4.4 0.4.4 0.4.4 0.4.4').join('\n|\n')}
`

const fixtures = {
  complex: `\\title "Complex Fixture"
\\tempo (120)
\\ts (4 4)
\\track "Lead Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
\\ac
0.6{pm lr}.4{dy mf}
|
\\ro
\\tempo (132.5 0.5)
3.5{v sl}.4 2.5{h}.4 0.4.4 0.6{t}.4
|
\\rc 2
\\ae (1)
2.6{nh}.4 0.6.4 0.6.4 0.6.4
|
\\ae (2)
2.6{nh v}.4 4.5{be (bend 0 0 15 4)}.4 5.4{h}.4 7.4.4{v}
|
\\ts (3 4)
(0.6 2.5 2.4).4{tu (3 2)} 4.3.8 5.3.8{tbe (custom 0 0 15 4)}
`,
  standard: `\\title "Standard GP7"
\\tempo (100)
\\ts (4 4)
\\track "Rhythm Guitar"
\\staff {tabs}
\\tuning (D4 A3 G3 D3 A2 D2)
\\voice
0.6.4 2.6.4 2.5.4 0.4.4
|
3.3.4 2.3.4 0.2.4 2.2.4
`,
  multi: `\\title "Multi Track GPX"
\\tempo (110)
\\ts (4 4)
\\track "Lead Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
0.6.4 2.5.4 2.4.4 0.3.4
|
3.5.4 2.5.4 0.4.4 2.4.4
\\track "Rhythm Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
(0.6 2.5 2.4).4 (0.6 2.5 2.4).4 (0.6 2.5 2.4).4 (0.6 2.5 2.4).4
|
(0.6 2.5 2.4).4 (0.6 2.5 2.4).4 (0.6 2.5 2.4).4 (0.6 2.5 2.4).4
\\track "Bass"
\\staff {tabs}
\\tuning (G2 D2 A1 E1)
\\voice
0.4.4 0.4.4 0.4.4 0.4.4
|
3.4.4 3.4.4 3.4.4 3.4.4
`,
  malformed: `\\title "Malformed Repeat GPX"
\\tempo (120)
\\ts (4 4)
\\track "Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
0.6.4 2.5.4 2.4.4 0.3.4
|
\\rc 2
3.5.4 2.5.4 0.4.4 2.4.4
`,
  pickupTempo: `\\title "Pickup Tempo GP8"
\\tempo (120)
\\ts (4 4)
\\track "Lead Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
\\voice
\\ac
\\tempo (140 0.25)
0.6.4 1.6.4
|
0.6.4 2.5.4 2.4.4 0.3.4
`,
  overLimit: overLimitTex,
  practiceJourney: practiceJourneyTex,
}

for (const [name, tex] of Object.entries(fixtures)) {
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex)
  const bytes = new alphaTab.exporter.Gp7Exporter().export(score, new alphaTab.Settings())
  fs.writeFileSync(join(rawDirectory, `${name}.zip`), bytes)
  console.log(name, 'bars', score.masterBars.length, 'tracks', score.tracks.length)
}
