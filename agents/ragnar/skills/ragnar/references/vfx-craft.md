# Ragnar craft notes

## Shot-type recipes

**Set extension / matte painting.** Lock the foreground plate (real or generated). Outpaint or
generate the extension as a still at higher resolution than the shot, add atmospheric
perspective (lower contrast, lifted blacks, cooler hue with distance), then animate with a slow
camera move (parallax sells depth: near layers move more than far ones). Add moving life
(birds, smoke, flags, traffic) so the painting doesn't read as a still.

**Creature.** Character sheet first (front, side, 3/4, back, scale reference next to a human).
Define the anatomy logic: where weight sits, how it moves (reference a real animal's gait).
Animate from an approved hero still. Keep shots short (3-6 s) and give the creature one clear
action per shot. Interaction with the ground (dust, footprints, debris) is what sells weight.

**Destruction / FX sims.** Real reference footage of the same material (concrete fractures
in chunks + dust, glass in shards + glints, wood splinters). Timing: big things are slow —
a 20-storey building takes 8-10 s to fall. Always add secondary FX: dust plume, small debris,
camera shake proportional to distance, sound delay for far events.

**Fire / smoke / explosions.** Fire lights its surroundings (flicker on nearby surfaces);
smoke from fuel is black, from wood grey-white. Explosions: flash (1-2 frames), fireball,
then smoke column and falling debris. Shockwave dust ring on the ground.

**Water.** Scale gives itself away in water: droplet size and spray speed must match the scale
of the shot. Foam, spray and mist layers are what make ocean shots photoreal.

**Digital human / de-aging.** Highest risk. Keep it to medium-wide shots, short duration,
limited facial performance, side or 3/4 light. Never without the person's consent.

**Day-for-night.** Underexpose 2-3 stops, push blue in shadows (not highlights), keep a
motivated key (moon, practicals), lower saturation, keep blacks with detail.

**Screen replacement / clean-up.** Track corners, match screen glow and reflections, add
moiré-free softness; paint-out with clean plates or generated fill, check for frame-to-frame
texture boil.

## Cinematographer prompt vocabulary

- Lenses: 14-24 mm (scale, distortion), 35 mm (natural, storytelling), 50 mm (neutral), 85-135 mm
  (compression, portraits), anamorphic (oval bokeh, horizontal flares, 2.39:1).
- Moves: locked-off, push-in / dolly-in, pull-out, truck left/right, crane up/down, orbit,
  handheld, Steadicam follow, drone reveal, whip pan, rack focus, snap zoom.
- Light: hard / soft, key / fill / rim / back, golden hour, blue hour, overcast, low sun,
  practicals, sodium vapour, neon, volumetric god rays, haze, bounce.
- Texture: 35 mm grain, Kodak 5219 look, halation, gate weave (subtle), lens breathing,
  chromatic aberration, bloom.
- Composition: rule of thirds, symmetry, negative space, foreground framing, low angle (power),
  high angle (vulnerability), Dutch angle (unease), over-the-shoulder.

## Common AI-video failures and fixes

| Failure | Fix |
|---|---|
| Faces drift between shots | Reuse the same character element / reference image; image-to-video from an approved still |
| Hands mangled | Hide hands (framing, props, motion blur), or shorten the shot |
| Morphing mid-shot | Shorter duration, one action per shot, end-frame constraint |
| Floaty weight | Add impact cues in the prompt (dust, camera shake), slow big objects, speed small ones |
| Text garbled | Add text in comp, not in generation |
| Too clean / "CG" look | Grain, halation, lens softness and atmospheric haze in comp |
| Shots don't cut together | Match lens, light direction and palette in briefs; grade to a hero frame |
| Camera ignores the move | Put the camera move first in the prompt, one move only |

## Local ffmpeg snippets

```bash
# QC: pull 1 frame per second as PNGs
ffmpeg -i shot.mp4 -vf fps=1 qc/frame_%03d.png
# Film grain + slight vignette
ffmpeg -i in.mp4 -vf "noise=alls=8:allf=t,vignette=PI/5" -c:v libx264 -crf 14 out.mp4
# Letterbox to 2.39:1 inside 16:9
ffmpeg -i in.mp4 -vf "crop=iw:iw/2.39,pad=iw:iw*9/16:(ow-iw)/2:(oh-ih)/2" out.mp4
# Green-screen key over a background plate
ffmpeg -i bg.mp4 -i fg.mp4 -filter_complex "[1]chromakey=0x00ff00:0.12:0.08[k];[0][k]overlay" out.mp4
# ProRes 422 HQ master
ffmpeg -i in.mp4 -c:v prores_ks -profile:v 3 -c:a pcm_s16le master.mov
# Loudness normalise for social (-14 LUFS)
ffmpeg -i in.mov -af loudnorm=I=-14:TP=-1:LRA=11 -c:v copy out.mov
```
