# Full Capacity audio

The original field recordings and instrument samples are credited in the [project README](../README.md). These additions use only those CC0 sounds. No external service, voices or new samples are required at run time.

| File | Sound and source |
| --- | --- |
| `canopy.mp3` | Opening set in D major. A rolling triplet rhythm, pitched wood and hand percussion made by filtering Kenney’s `tick` and `erase`, with a lower string response cut from `go` and `win`. |
| `headliner.mp3` | Main set in G minor. A club groove, broken beats, a snare build and a brass-like answer, using FlavioConcini’s `music`, claps from LudwigMueller’s `cheer` and layered leads from Kenney’s `go` and `win`. |
| `packed.mp3` | 42 seconds of layered voices and six short pressure calls, cut from BeeProductive’s `dense` and xkeril’s `crowd` without the squeal and the close conversation. Replaces the unlayered `dense` at run time. |
| `audience.mp3` | 113 seconds of overlapping groups from xkeril’s `crowd` and BeeProductive’s `dense`, with the isolated words, whistle and foreground laughter cut away. The short `crowd` loop is a loading fallback. Short, separately faded excerpts from `crowd` bring out a few people near the stage without looping the whole conversation. |
| `arrival.mp3` | A short welcome cut from LudwigMueller’s `cheer`; the previous act’s ovation covers short set changes. |
| `linecheck.mp3` | Pre-show mic and drum check cut from `music`, `cheer` and `go`. |
| `terrace.mp3` | Call and response from resonant bands of BeeProductive's `dense`, with claps and whistles from `cheer` and a drum from `music`. |
| `whistle.mp3` | The whistle in `cheer`, isolated, pitched and echoed. |
| `atrium.mp3` | A PA chime from `go` with filtered voices from `dense` and xkeril's `crowd`. |
| `market.mp3` | Pitched and layered `go` and `win` bells with a shaker cut from `music`. |

Each new loop includes an extra copy of its first three seconds for the seam. The two sets run at 124 bpm for 48 bars (92.90 seconds before the tail). Keep them on that grid when replacing the files, or update the beat and length together in `src/sound.js`. The old drum loop supplies four variations of the warning pulse and covers missing arrangements.

## Listening checks

Run `node tools/sound-regression.cjs` with Playwright and Chromium (optional `PLAYWRIGHT` and `CHROMIUM` paths). This checks the actual Web Audio graph independently of the 3D renderer. Also play the game with sound on at the default volume:

- The bottleneck: listen close to the same stage in both sets, across the break, and again from above. Individual voices should fall away before the band. Once a warning begins, those voices should give way to the warning.
- Stadium: compare a normal queue with sustained danger **before** a siren. Compare a stand with the pitch, then pause and resume.
- The trade fair: move through a hall doorway and back. The PA and reflections should follow the building, not the whole map.
- The downpour: pause and seek during the shower. The outdoor bed must not replace the weather. Listen through a full rain loop: the baked overlap should not replay its intro or dip at the join.
