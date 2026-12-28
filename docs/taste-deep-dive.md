# Taste deep dive — approved references (2026-12-28)

Mati: "do a kind of deep dive for every approved reference i do."
Each reference below was fetched (Behance slug URLs; bare IDs 404) and
analyzed: composition, palette, typography→no-words translation,
motion/transitions/effects, pacing, engine technique mapping.
Analyses are also written into each seed's `note` in
`src/References.tsx`; the load-time repair refreshes library.json
notes/URLs/tags from seed while preserving Mati's approved/rejected
status — so approved entries inherit the deep dive on next open.
Direct library.json write needs the Supabase service-role key /
his authenticated session, not available to the agent.

Evidence honesty: Behance text fetch exposes metadata/descriptions,
not video frames, for most projects. Items marked [seed] rest on
seed tags/thumbnail; [page] verified from fetched page.

## Per reference

1. **Betano X Bayern Munich** [page] 15s spot: illustrated tableau
accretes layer by layer (Effenberg penalty → legends → Feldherrnhalle
lions as fans → Kane + Allianz), one continuous zoom-out, ball leads
eye between scenes. Club-red field, hero cutouts. No-words: logo
payoff → crest/hero lockup. Engine: layered cutout planes added on
beat over club-color gradient, slow zoom-out, ball/object wipe,
final tableau hold.
2. **ESPN Monday Night Football** [page credits; seed style] dark
base, saturated accent, light streaks, broadcast HUD system.
No-words: condensed type → thick bars, brackets, outlined numerals.
Engine: dark blurred base + accent, HUD brackets slide on beats,
diagonal light-streak wipe, 2.5D push-in.
3. **Magma Obsidian** [seed; page inaccessible] dark obsidian field,
magma glow/rim, ember particles, hand-drawn boil. Engine: dark
grade + rim-glow cutout edge, particle layer, grain, slow push-in.
Atmosphere module, not layout.
4. **Teaser Ederson** [seed] single hero cutout over Brazil-color
field, negative space, tension buildup → payoff reveal. Engine:
long slow zoom, light/particles build, one hard payoff cut at drop.
Single-photo opener template.
5. **Premier League TV** [page; seed ID corrected 761861107→61861107]
broadcast system, "Field of Play" reactive motion, layered depth,
HUD brackets. No-words: pitch-line geometry/bars/panels. Engine:
master system — parallax planes + pitch-line HUD, spring panel
wipes, reactive beat pops, consistent accent field.
6. **INTER Chinese New Year** [page] three players → three dragons,
episodic one-hero stages, particles, club field. No-words: numbering
→ outlined numerals / three-beat sequence. Engine: one subject per
beat, themed field, mid-shot duotone/color-takeover "transform",
next hero. Three-hero rotation.
7. **Match Day** [page tags; seed] editorial grid, hero cutout,
oversized outlined numeral. No-words: poster type → grid bars +
number shape. Engine: panel grid from photo crops (subject whole),
giant outlined numeral parallax layer, bars wipe on beats.
8. **Football advertising** [seed; page inaccessible] full-bleed
action, motion trails, saturated accent, no frame/HUD. Engine:
directional ghost-trail (offset cutout copies along action vector),
accent streaks, beat punch-in. Immersive variant.
9. **Movistar+ football reel** [seed; page inaccessible] broadcast
HUD, beat-rhythmic cutting, parallax planes. Engine: beat-grid
edit, 2.5D push per shot, HUD brackets in/out, accent wipe on
phrase change. Pacing template for futty renders.
10. **Football Animation Video** [page meta; seed] cutout hero over
flat graphic field, object-driven transition, speed lines. Engine:
ball-as-wipe circular mask following trajectory, SVG speed-line
bursts aligned to motion, spring cutout entrance, subject uncropped.
11. **Football animation** [page meta; seed] 2.5D parallax, hero over
club-color field. Engine: 3-layer stack (field slow scale, mid
shapes ±20px, hero ∓10px), grain/vignette unify. Safest variation
module: randomize drift/hue from kit.
12. **Portugal Football Observatory** [page] infographic system,
editorial grid, HUD brackets, clean minimal. Least transferable
(text/data native): keep grammar only — grid, brackets, abstract
bars animating on beats. Engine: HUD module, bar builds compressed
to 6–10 frames. Clean variant.
13. **FIFA Qatar motion graphic** [page] broadcast HUD, particles,
crest payoff. Palette inference maroon/gold. Engine: gold particle
field, HUD draw-on, crest scale+glow+light sweep, hold. Crest slot
= club crest or outlined number, never wordmark.
14. **Liverpool vs Juventus** [page; 7s Vimeo] split-panel versus,
Salah vs Ronaldo cutouts, dark base, red vs black/white. No-words:
"VS" → diagonal seam/flash divider. Engine: two clip-path panels
slam in on beat, seam flash+shake, SFX hit. Reel-native pacing.
15. **Brasileirão Betano score animation** [page] broadcast bars/
stripes system, saturated accent. No-words: score numerals dropped,
bar system only. Engine: 4–7 skewed bars, staggered spring
entrances, bar-wipe scene transitions. Transition language variant.
16. **Football Trainer ad** [page] live-action fast-paced commercial,
full-bleed, trails. Lesson editorial: aggressive punch-ins,
directional motion-blur trails, whip-pans — photos feel filmed.
17. **Morocco Football outro** [page] crest payoff on national-color
field, glow. Engine: end-card — field darkens, crest spring scale,
radial glow, light sweep masked to crest, particle dust, hold.
Designed ending for every render.
18. **International Tournament edit** [page; seed] beat-rhythmic
cutting, freeze explosion, particles. Engine: freeze hero, radial
particle/shard burst on drop, scale punch+shake, cuts quantized to
futty beat grid. Closest seed to target reel feel.
19. **Florence Logo Animation** [thumbnail] centered circular crest,
navy field, white ring, red fleur-de-lis. No-words: ring/shield
geometry draw-on, no lettering. Engine: SVG crest stroke draw-on,
spring overshoot, flat club field. Outro/payoff module 1.5–2s.
20. **Yugoslavia football graphic** ⚠ BROKEN SEED: page 404,
thumbnail is sepia newspaper collage (man at vintage mic, white-
keylined cutout), no football. Usable device only: duotone print
texture + keylined cutout + grain. Fix or drop — teaches wrong taste.
21. **GALACTIK STADIUM** ⚠ search URL; top result is low-poly 3D
sci-fi scenes, not stadium graphics. Extract only: giant simple
shape backdrop, fog/particles, slow push-in. Needs direct URL.
22. **Rangers FC** ⚠ search URL; top result flat illustration:
back-view fan, arms spread at Ibrox gates, navy + red accent.
Engine: foreground architectural frame layer, subject centered,
selective saturation accent pop. Relabel honestly.
23. **SportGraphics matchday** [showcase] editorial poster grid,
crest-vs-crest discs, pitch line-diagram, player panel, navy/white.
Closest to our stack: data-driven React templates, skin variants.
Engine: grid zones, pitch diagram graphic, crest discs, variation
via skin swap not just photo shuffle.
24. **Submagic viral shorts** [showcase] anti-reference for type
(popping words banned); borrow retention metronome: crash zooms,
pattern interrupts every 4–6 beats, SFX punctuation, no dead air.
Visual pop replaces caption pop.
25. **Fluidmotion backgrounds** [showcase] animated aurora/orb/
particle fields, dark base + one luminous gradient, wordless by
design. Engine: shader/gradient plate tinted club colors behind
cutout — upgrades liked zoom-out-over-gradient; field itself moves.
26. **Banger Show music visuals** [showcase] audio-reactive 3D
object, magenta/blue nebula, halftone starburst, black base.
Engine: bass→scale punch/starburst flash, bars→photo swaps,
drop→flash+cutout swap; halftone texture overlay. Pacing model
for futty renders.

## Common patterns = Mati's taste

- **Layer stack:** animated club-color/dark field → hero cutout
(subject whole, never sliced) → graphic devices (HUD brackets,
bars, outlined numerals, pitch lines, crest) → beat-grid pacing →
crest/hero payoff hold.
- **Palette:** dark or club-color base + exactly one saturated
accent + white. Outliers are the broken seeds (#20, #21).
- **Typography is the main device in references; translation is
geometry** — bars, brackets, numerals-as-shapes, seams, rings.
Never words popping up.
- **Pacing poles:** beat-led fast cutting (#9, #14, #18, #24, #26)
over slow ambient field motion (#11, #25); buildup teaser (#4)
and payoff hold (#13, #17, #19) as contrast. No slideshow pacing.
- **Variation:** skin/identity swap (#23) + field hue from kit
(#11, #25) + technique rotation — not same skeleton recolored.
- **Repair queue:** #20 drop/fix, #21/#22 direct project URLs +
honest labels, #5 ID corrected, bare Behance IDs need slugs.
