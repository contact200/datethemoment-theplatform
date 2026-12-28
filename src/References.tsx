import { useCallback, useEffect, useRef, useState } from "react"
import { supabase } from "./lib/supabase"

// References (Mati 2026-12-28): taste intake INSIDE the platform, so the
// platform/engine learns what he likes instead of references living in chat.
// Paste any link (Behance/Instagram/YouTube/…) or upload image/video, tag
// Like / Hate, optional note. Grid with previews, delete.
//
// Storage (existing pattern, no new table/migration needed): the private
// dtm-uploads bucket (authenticated insert/select/delete policies already
// live). Library JSON at references/<user_id>/library.json, uploads at
// references/<user_id>/files/<uuid>.<ext>. The motion engine and the daily
// reference-scrape agent read/write the same JSON server-side with the
// service-role key — see docs/references.md for the exact API + schema.
const BUCKET = "dtm-uploads"
const BLUE = "#2563eb"

export type ReferenceItem = {
  id: string
  kind: "link" | "image" | "video"
  url: string // external URL for links; "" for uploads
  storage_path: string // bucket path for uploads; "" for links
  title: string
  verdict: "like" | "hate"
  status?: "pending" | "approved" | "rejected"
  tags?: string[]
  thumbnail?: string
  animated?: string // hover-play animated preview (gif/webp/mp4)
  note: string
  source: "platform" | "daily-scrape" | "seed" | "seed-v2" | "seed-v3"
  organization_id: string
  created_at: string
}

const SEED: ReferenceItem = {
  id: "seed-behance-football-motion",
  kind: "link",
  url: "https://www.behance.net/search/projects/football%20motion%20graphics%20after%20effects",
  storage_path: "",
  title: "Behance — football motion graphics (After Effects)",
  verdict: "like",
  note: "Hero cutouts over club-color fields, layered depth, outlined numbers as graphic shapes, bars/HUD brackets, grain, light streaks, dark base + saturated accent. No words in our reels.",
  source: "seed",
  organization_id: "",
  created_at: "2026-12-28T20:43:00.000Z",
}

const PENDING_SEEDS: ReferenceItem[] = [
  { id: "seed-pending-1", kind: "link", url: "https://www.behance.net/gallery/230989091", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/4a50ff230989091.Y3JvcCwxMTk0LDkzNCwxMDMsMA.png", title: "Betano X Bayern Munich", verdict: "like", status: "pending", tags: ["hero-cutout", "club-color-field", "broadcast"], note: "Betano X Bayern Munich: player cutout hero over graphic field, club-color background field, broadcast package framing/HUD. No words in our reels; subject stays whole. DEEP DIVE: 15s accreting tableau, continuous zoom-out, ball leads eye; layered cutout planes on beat over club field, final hero lockup. Logo payoff -> crest reveal, no words.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-2", kind: "link", url: "https://www.behance.net/gallery/117057429", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/7c53f6117057429.Y3JvcCw5OTUsNzc4LDQ2MywxNTA.jpg", title: "ESPN Monday Night Football", verdict: "like", status: "pending", tags: ["dark-base", "saturated-accent", "light-streaks", "broadcast"], note: "ESPN Monday Night Football: dark base with saturated accent, high-saturation accent color, light streaks, broadcast package framing/HUD. No words in our reels; subject stays whole. DEEP DIVE: dark base + saturated accent + light streaks, broadcast HUD; type -> bars/brackets/outlined numerals; streak wipe, 2.5D push, sting pacing.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-3", kind: "link", url: "https://www.behance.net/gallery/123094301", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/9a3d59123094301.Y3JvcCwxMDc5LDg0NCwyMjcsMA.jpg", title: "Magma Obsidian", verdict: "like", status: "pending", tags: ["dark-base", "glow", "particles"], note: "Magma Obsidian: dark base with saturated accent, glow/rim light, particle atmosphere. No words in our reels; subject stays whole. DEEP DIVE: obsidian dark field, magma rim-glow, ember particles, hand-drawn boil; atmosphere module: rim-glow cutout, particles, grain, slow push.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-4", kind: "link", url: "https://www.behance.net/gallery/252610443", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/cfa7df252610443.Y3JvcCwxMzgwLDEwODAsMjQyLDA.png", title: "Teaser Ederson Sele\u00e7\u00e3o Brasileira", verdict: "like", status: "pending", tags: ["hero-cutout", "club-color-field", "cinematic-buildup"], note: "Teaser Ederson Sele\\u00e7\\u00e3o Brasileira: player cutout hero over graphic field, club-color background field, tension-buildup pacing. No words in our reels; subject stays whole. DEEP DIVE: single hero, Brazil field, negative space, tension buildup -> payoff; long slow zoom opener, one hard drop cut.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-5", kind: "link", url: "https://www.behance.net/gallery/761861107", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/6705c761861107.Y3JvcCwxMzgwLDEwODAsMjcwLDA.jpg", title: "Premier League TV Experience", verdict: "like", status: "pending", tags: ["broadcast", "layered-depth", "hud-brackets"], note: "Premier League TV Experience: broadcast package framing/HUD, layered depth/parallax planes, HUD bracket graphics. No words in our reels; subject stays whole. DEEP DIVE: Field-of-Play reactive broadcast system, parallax planes, HUD brackets; pitch-line geometry replaces type; spring panel wipes, beat pops. Master system reference.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-6", kind: "link", url: "https://www.behance.net/gallery/191975273", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/afc0ad191975273.Y3JvcCwxMzE3LDEwMzAsMjY3LDE2.png", title: "INTER / Chinese New Year", verdict: "like", status: "pending", tags: ["club-color-field", "hero-cutout", "particles"], note: "INTER / Chinese New Year: club-color background field, player cutout hero over graphic field, particle atmosphere. No words in our reels; subject stays whole. DEEP DIVE: three heroes, three stages, particles; mid-shot duotone/color-takeover transform per hero; three-beat rotation, numerals as shapes.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-7", kind: "link", url: "https://www.behance.net/gallery/180353801", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/f3d1e3180353801.Y3JvcCwxNzAyLDEzMzIsMzI4LDA.png", title: "Match Day", verdict: "like", status: "pending", tags: ["editorial-layout", "hero-cutout", "outlined-numbers"], note: "Match Day: editorial grid layout, player cutout hero over graphic field, outlined jersey-number shapes. No words in our reels; subject stays whole. DEEP DIVE: editorial grid + oversized outlined numeral; poster type -> grid bars/number shape; panel grid subject-whole, numeral parallax, bar wipes.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-8", kind: "link", url: "https://www.behance.net/gallery/233457661", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/c1cd25233457661.Y3JvcCwyNzMwLDIxMzYsMTU1LDA.png", title: "Football advertising", verdict: "like", status: "pending", tags: ["full-bleed", "action-trails", "saturated-accent"], note: "Football advertising: full-bleed immersive frame, action/motion trails, high-saturation accent color. No words in our reels; subject stays whole. DEEP DIVE: full-bleed action, directional ghost trails, saturated accent, no HUD; trail copies along action vector, beat punch-in.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-9", kind: "link", url: "https://www.behance.net/gallery/112257345", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/e668fc112257345.Y3JvcCwxMzgwLDEwODAsNzEsMA.png", title: "Movistar+ football reel", verdict: "like", status: "pending", tags: ["broadcast", "rhythmic-cuts", "layered-depth"], note: "Movistar+ football reel: broadcast package framing/HUD, beat-rhythmic cutting, layered depth/parallax planes. No words in our reels; subject stays whole. DEEP DIVE: broadcast HUD, beat-grid cutting, parallax planes; accent wipe on phrase change. Futty pacing template.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-10", kind: "link", url: "https://www.behance.net/gallery/211690711", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/b039f5211690711.Y3JvcCwxMzgwLDEwODAsMjI1LDA.png", title: "Football Animation Video", verdict: "like", status: "pending", tags: ["object-transition", "speed-lines", "hero-cutout"], note: "Football Animation Video: object-driven transition, speed lines, player cutout hero over graphic field. No words in our reels; subject stays whole. DEEP DIVE: cutout over flat field, object-driven transition, speed lines; ball-as-wipe mask, SVG line bursts, spring entrance.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-11", kind: "link", url: "https://www.behance.net/gallery/237687599", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/9ae21f237687599.Y3JvcCwyMTYwLDE2ODksMCwzMjY.jpg", title: "Football animation", verdict: "like", status: "pending", tags: ["parallax", "hero-cutout", "club-color-field"], note: "Football animation: 2.5D parallax depth, player cutout hero over graphic field, club-color background field. No words in our reels; subject stays whole. DEEP DIVE: 2.5D parallax 3-layer stack over club field; differential drift, grain unify; randomize drift/kit hue per render.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-12", kind: "link", url: "https://www.behance.net/gallery/155719735", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/9666ee155719735.Y3JvcCwxMzgwLDEwODAsMjcwLDA.jpg", title: "Portugal Football Observatory", verdict: "like", status: "pending", tags: ["editorial-layout", "clean", "hud-brackets"], note: "Portugal Football Observatory: editorial grid layout, clean minimal composition, HUD bracket graphics. No words in our reels; subject stays whole. DEEP DIVE: infographic grid/HUD grammar only, text dropped; brackets draw-on, abstract bars on beats, clean variant.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-13", kind: "link", url: "https://www.behance.net/gallery/171659531", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/ef35c5171659531.Y3JvcCwxMDgsNjMyLDAsMA.jpg", title: "FIFA World Cup Qatar motion graphic", verdict: "like", status: "pending", tags: ["broadcast", "crest-payoff", "particles"], note: "FIFA World Cup Qatar motion graphic: broadcast package framing/HUD, crest/logo payoff ending, particle atmosphere. No words in our reels; subject stays whole. DEEP DIVE: broadcast HUD + gold particles + crest payoff; crest glow/light sweep hold, never wordmark.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-14", kind: "link", url: "https://www.behance.net/gallery/126463077", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/5fbb9c126463077.Y3JvcCwxMzgwLDEwODAsMjkwLDA.png", title: "Liverpool vs Juventus", verdict: "like", status: "pending", tags: ["split-panels", "hero-cutout", "dark-base"], note: "Liverpool vs Juventus: split-panel composition, player cutout hero over graphic field, dark base with saturated accent. No words in our reels; subject stays whole. DEEP DIVE: 7s split-panel versus, dark base, red vs black/white; VS -> diagonal seam flash; panels slam on beat, shake+SFX hit.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-15", kind: "link", url: "https://www.behance.net/gallery/211537947", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/f11cbf211537947.Y3JvcCwxMDgwLDg0NCwwLDExNw.png", title: "Brasileir\u00e3o Betano score animation", verdict: "like", status: "pending", tags: ["broadcast", "bars-stripes", "saturated-accent"], note: "Brasileir\\u00e3o Betano score animation: broadcast package framing/HUD, bars/stripes graphic system, high-saturation accent color. No words in our reels; subject stays whole. DEEP DIVE: broadcast bar/stripe system; score numerals dropped, bars only; staggered spring bars, bar-wipe transitions.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-16", kind: "link", url: "https://www.behance.net/gallery/148435811", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/27bdf1148435811.Y3JvcCwxMTgzLDkyNiw1MzksMTE0MA.png", title: "Football Trainer ad", verdict: "like", status: "pending", tags: ["hero-cutout", "full-bleed", "action-trails"], note: "Football Trainer ad: player cutout hero over graphic field, full-bleed immersive frame, action/motion trails. No words in our reels; subject stays whole. DEEP DIVE: live-action fast commercial; editorial lesson: punch-ins, motion-blur trails, whip-pans, photos feel filmed.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-17", kind: "link", url: "https://www.behance.net/gallery/208218827", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/d4d417208218827.Y3JvcCw4OTQsNzAwLDI1Miww.jpg", title: "Morocco Football outro", verdict: "like", status: "pending", tags: ["crest-payoff", "club-color-field", "glow"], note: "Morocco Football outro: crest/logo payoff ending, club-color background field, glow/rim light. No words in our reels; subject stays whole. DEEP DIVE: crest outro on national field, glow; end-card spring crest, light sweep, particles, hold. Designed ending.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-18", kind: "link", url: "https://www.behance.net/gallery/215303143", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/42f17d215303143.Y3JvcCwxMDg2LDg1MCwyLDA.png", title: "International Football Tournament edit", verdict: "like", status: "pending", tags: ["rhythmic-cuts", "freeze-explosion", "particles"], note: "International Football Tournament edit: beat-rhythmic cutting, freeze explosion, particle atmosphere. No words in our reels; subject stays whole. DEEP DIVE: beat cutting + freeze explosion + particles; freeze hero, radial burst on drop, cuts on futty beat grid. Closest to target feel.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-19", kind: "link", url: "https://www.behance.net/gallery/125873837", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/a82280125873837.Y3JvcCw4MDgsNjMyLDAsMA.jpg", title: "Florence Logo Animation", verdict: "like", status: "pending", tags: ["crest-payoff", "clean", "cinematic-buildup"], note: "Florence Logo Animation: crest/logo payoff ending, clean minimal composition, tension-buildup pacing. No words in our reels; subject stays whole. DEEP DIVE: centered crest, navy/white/red, ring geometry draw-on no lettering; SVG crest spring outro 1.5-2s.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-20", kind: "link", url: "https://www.behance.net/gallery/156876197", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/235c06156876197.Y3JvcCwxMDgwLDg0NCwwLDc1MQ.jpg", title: "Yugoslavia football graphic", verdict: "like", status: "pending", tags: ["grain", "editorial-layout", "dark-base"], note: "Yugoslavia football graphic: film grain texture, editorial grid layout, dark base with saturated accent. No words in our reels; subject stays whole. DEEP DIVE WARNING: page 404, thumbnail sepia newspaper collage not football; only device = duotone texture + white-keylined cutout + grain. Fix or drop seed.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-21", kind: "link", url: "https://www.behance.net/search/projects/GALACTIK%20STADIUM", storage_path: "", thumbnail: "", title: "GALACTIK STADIUM (stadium graphics)", verdict: "like", status: "pending", tags: ["stadium", "dark-base", "glow"], note: "GALACTIK STADIUM (stadium graphics): stadium-scale graphics, dark base with saturated accent, glow/rim light. No words in our reels; subject stays whole. DEEP DIVE WARNING: search URL, top result 3D sci-fi not stadium graphics; extract giant shape backdrop + fog/particles + slow push only. Needs direct URL.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-22", kind: "link", url: "https://www.behance.net/search/projects/Rangers%20FC%20stadium%20graphics", storage_path: "", thumbnail: "", title: "Rangers FC (stadium graphics)", verdict: "like", status: "pending", tags: ["club-color-field", "crest-payoff", "broadcast"], note: "Rangers FC (stadium graphics): club-color background field, crest/logo payoff ending, broadcast package framing/HUD. No words in our reels; subject stays whole. DEEP DIVE WARNING: search URL, flat illustration fan at gates navy/red; foreground architectural frame, subject centered, selective saturation. Relabel.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-23", kind: "link", url: "https://remotion.dev/showcase#sportgraphics-matchday", storage_path: "", thumbnail: "https://image.mux.com/o5LORQ00mPIa3ojlseQP2ElqM02rX8JphTxm7qG3o26hI/thumbnail.jpg?width=640", animated: "https://image.mux.com/o5LORQ00mPIa3ojlseQP2ElqM02rX8JphTxm7qG3o26hI/animated.gif?width=640", title: "SportGraphics matchday (Remotion)", verdict: "like", status: "pending", tags: ["editorial-layout", "club-color-field", "broadcast"], note: "SportGraphics matchday (Remotion): editorial grid layout, club-color background field, broadcast package framing/HUD. No words in our reels; subject stays whole. DEEP DIVE: poster grid, crest discs, pitch line-diagram, navy/white; data-driven skins = variation via skin swap. Closest to our stack.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-24", kind: "link", url: "https://remotion.dev/showcase#submagic-viral-shorts", storage_path: "", thumbnail: "https://image.mux.com/CjBZygWogZoMptDHSOgYFZ9019oQMIkQqliQlgpWpyP4/thumbnail.jpg?width=640", animated: "https://image.mux.com/CjBZygWogZoMptDHSOgYFZ9019oQMIkQqliQlgpWpyP4/animated.gif?width=640", title: "Submagic viral shorts (Remotion)", verdict: "like", status: "pending", tags: ["rhythmic-cuts", "punch-in", "sfx"], note: "Submagic viral shorts (Remotion): beat-rhythmic cutting, punch-in camera moves, sound-design punctuation. No words in our reels; subject stays whole. DEEP DIVE: anti-reference type (words banned); borrow crash zooms, pattern interrupts, SFX punctuation, no dead air; visual pop replaces caption pop.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-25", kind: "link", url: "https://remotion.dev/showcase#fluidmotion-animated-backgrounds", storage_path: "", thumbnail: "https://image.mux.com/eLyQruncRGvNahd3n9hB44OuziMYqGgS8R1xyhbz02s4/thumbnail.jpg?width=640", animated: "https://image.mux.com/eLyQruncRGvNahd3n9hB44OuziMYqGgS8R1xyhbz02s4/animated.gif?width=640", title: "Fluidmotion animated backgrounds (Remotion)", verdict: "like", status: "pending", tags: ["gradient-field", "particles", "cinematic-buildup"], note: "Fluidmotion animated backgrounds (Remotion): animated gradient field, particle atmosphere, tension-buildup pacing. No words in our reels; subject stays whole. DEEP DIVE: animated aurora/orb field dark + luminous gradient, wordless; club-tinted shader plate behind cutout, field moves.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-pending-26", kind: "link", url: "https://remotion.dev/showcase#banger-show-music-visuals", storage_path: "", thumbnail: "https://image.mux.com/nDU01DSCFdvie6l9Z8u557TwSvJMsnhO3pfTqqXDuPbQ/thumbnail.jpg?width=640", animated: "https://image.mux.com/nDU01DSCFdvie6l9Z8u557TwSvJMsnhO3pfTqqXDuPbQ/animated.gif?width=640", title: "Banger Show music visuals (Remotion)", verdict: "like", status: "pending", tags: ["music-driven", "strobe-editorial", "dark-base"], note: "Banger Show music visuals (Remotion): music-driven pacing, strobe editorial flashes, dark base with saturated accent. No words in our reels; subject stays whole. DEEP DIVE: audio-reactive nebula/starburst/halftone on black; bass->punch/flash, bars->swaps, drop->flash+swap. Futty pacing model.", source: "seed", organization_id: "", created_at: "2026-12-28T20:46:00.000Z" },
  { id: "seed-v2-1", kind: "link", url: "https://www.behance.net/gallery/193348593/After-Football-Soccer-broadcast-design", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/9d426b193348593.66b504c577600.jpg", title: "After Football \u2014 Soccer broadcast design", verdict: "like", status: "pending", tags: ["broadcast", "split-panels"], note: "After Football \\u2014 Soccer broadcast design: broadcast package framing/HUD, split-panel composition. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-2", kind: "link", url: "https://www.behance.net/gallery/20190701/FUBO-tv", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/max_1200/0d8d5920190701.562e72b165b73.png", title: "FUBO TV \u2014 sports broadcast identity", verdict: "like", status: "pending", tags: ["broadcast", "color-takeover"], note: "FUBO TV \\u2014 sports broadcast identity: broadcast package framing/HUD, color takeover wash. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-3", kind: "link", url: "https://www.behance.net/gallery/85460891/BR-Football-Champions-League-is-Back", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/c3db9985460891.5d7c49ca08d50.jpg", title: "BR Football \u2014 Champions League is Back", verdict: "like", status: "pending", tags: ["crest-payoff", "broadcast"], note: "BR Football \\u2014 Champions League is Back: crest/logo payoff ending, broadcast package framing/HUD. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-4", kind: "link", url: "https://www.behance.net/gallery/222857973/Nadeena-Soccer-Opener", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/61b8e8222857973.67ee884da924a.png", title: "Nadeena Soccer Opener", verdict: "like", status: "pending", tags: ["tunnel", "hero-cutout"], note: "Nadeena Soccer Opener: photo/stadium tunnel depth, player cutout hero over graphic field. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-5", kind: "link", url: "https://www.behance.net/gallery/103399045/Premier-League-Launch", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400_webp/8f4f90103399045.5f5e51bfd063d.png", title: "Premier League Launch", verdict: "like", status: "pending", tags: ["crest-payoff", "color-takeover"], note: "Premier League Launch: crest/logo payoff ending, color takeover wash. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-6", kind: "link", url: "https://www.behance.net/gallery/81751585/Nike-Merlin-Premier-League-Match-Ball-201920", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/a41f5281751585.5dc333ffac6dc.jpg", title: "Nike Merlin Premier League Match Ball", verdict: "like", status: "pending", tags: ["parallax", "trails"], note: "Nike Merlin Premier League Match Ball: 2.5D parallax depth, motion trails. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-7", kind: "link", url: "https://www.behance.net/gallery/240925457/ARSENAL-GUNNERS-2025-EDITION", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400_webp/28be08240925457.6949a288a9cf4.png", title: "Arsenal Gunners 2025 Edition", verdict: "like", status: "pending", tags: ["hero-cutout", "editorial"], note: "Arsenal Gunners 2025 Edition: player cutout hero over graphic field, editorial layout/grid. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-8", kind: "link", url: "https://www.behance.net/gallery/183945667/PARAMOUNT-English-Premier-League-Summer-Series", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/7ae46c183945667.65492b637ffac.png", title: "Paramount English Premier League Summer Series", verdict: "like", status: "pending", tags: ["split-panels", "contact-sheet"], note: "Paramount English Premier League Summer Series: split-panel composition, contact-sheet panel grid. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-9", kind: "link", url: "https://www.behance.net/gallery/16494583/2014-NBA-PLAYOFFS-BORN-TO-PLAY", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/max_1200/11fdc516494583.562acb8e17880.jpg", title: "NBA Playoffs \u2014 Born To Play", verdict: "like", status: "pending", tags: ["strobe", "freeze-explosion"], note: "NBA Playoffs \\u2014 Born To Play: strobe flash cuts, freeze explosion. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-10", kind: "link", url: "https://www.behance.net/gallery/2631239/DERRICK-ROSE-MATRIX-POSTER", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/hd/b2857019777605.56040e3ba87b7.jpg", title: "Derrick Rose Matrix Poster", verdict: "like", status: "pending", tags: ["trails", "speed-lines"], note: "Derrick Rose Matrix Poster: motion trails, speed lines. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-11", kind: "link", url: "https://www.behance.net/gallery/212276817/Abu-Dhabi-Formula-1-GP-2024", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/55178d212276817.6732703f6c4d0.jpg", title: "Abu Dhabi Formula 1 GP 2024", verdict: "like", status: "pending", tags: ["speed-lines", "broadcast"], note: "Abu Dhabi Formula 1 GP 2024: speed lines, broadcast package framing/HUD. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-12", kind: "link", url: "https://www.behance.net/gallery/239990063/FORMULA-1-OPENER-CONCEPT-BROADCAST", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400_webp/7d4805239990063.69358fc2889d7.jpg", title: "Formula 1 Opener Concept Broadcast", verdict: "like", status: "pending", tags: ["tunnel", "speed-lines"], note: "Formula 1 Opener Concept Broadcast: photo/stadium tunnel depth, speed lines. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-13", kind: "link", url: "https://www.behance.net/gallery/63599447/Formula-One-2018", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/fea48363599447.5ab5a81d9a56b.png", title: "Formula One 2018 identity", verdict: "like", status: "pending", tags: ["editorial", "duotone"], note: "Formula One 2018 identity: editorial layout/grid, duotone color treatment. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-14", kind: "link", url: "https://www.behance.net/gallery/85271347/AO-2019", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/925f7e85271347.5d7711560e0be.png", title: "Australian Open AO 2019", verdict: "like", status: "pending", tags: ["editorial", "split-panels"], note: "Australian Open AO 2019: editorial layout/grid, split-panel composition. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-15", kind: "link", url: "https://www.behance.net/gallery/beIN-Sports-News-Branding/15710145", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/max_1200/a16de515710145.562960e3668ba.jpg", title: "beIN Sports News Branding", verdict: "like", status: "pending", tags: ["broadcast", "contact-sheet"], note: "beIN Sports News Branding: broadcast package framing/HUD, contact-sheet panel grid. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-16", kind: "link", url: "https://www.behance.net/gallery/203323579/Fox-Sports-Rickwood-Field-Tribute", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/47b4aa203323579.66ba2631a1081.png", title: "Fox Sports Rickwood Field Tribute", verdict: "like", status: "pending", tags: ["editorial", "duotone"], note: "Fox Sports Rickwood Field Tribute: editorial layout/grid, duotone color treatment. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-17", kind: "link", url: "https://www.behance.net/gallery/100030209/Synovus-Atlanta-Braves", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/f0e163100030209.5eff94aa6b3ff.jpg", title: "Synovus Atlanta Braves", verdict: "like", status: "pending", tags: ["hero-cutout", "color-takeover"], note: "Synovus Atlanta Braves: player cutout hero over graphic field, color takeover wash. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-18", kind: "link", url: "https://www.behance.net/gallery/199359411/MLB-Central", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400_webp/d34f75199359411.665006d0bae5f.png", title: "MLB Central broadcast design", verdict: "like", status: "pending", tags: ["broadcast", "split-panels"], note: "MLB Central broadcast design: broadcast package framing/HUD, split-panel composition. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-19", kind: "link", url: "https://www.behance.net/gallery/66194117/ESPN-MLB-REBRAND", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/77513866194117.5b0ddb3343654.png", title: "ESPN MLB Rebrand", verdict: "like", status: "pending", tags: ["color-takeover", "broadcast"], note: "ESPN MLB Rebrand: color takeover wash, broadcast package framing/HUD. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-20", kind: "link", url: "https://www.behance.net/gallery/195736535/Official-Matchday-Designs-Vol2", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/max_808/3527fa195736535.Y3JvcCwxOTIwLDE1MDEsMCwyMDk.png", title: "Official Matchday Designs Vol.2 2023/24", verdict: "like", status: "pending", tags: ["contact-sheet", "hero-cutout"], note: "Official Matchday Designs Vol.2 2023/24: contact-sheet panel grid, player cutout hero over graphic field. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-21", kind: "link", url: "https://www.behance.net/gallery/31348745/AHABER-SPORTS-NEWS-OPENER-2016", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/b1eddd31348745.564c8f6096442.jpg", title: "A Haber Sports News Opener", verdict: "like", status: "pending", tags: ["freeze-explosion", "broadcast"], note: "A Haber Sports News Opener: freeze explosion, broadcast package framing/HUD. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-22", kind: "link", url: "https://www.behance.net/gallery/142255279/CBS-Inside-College-Basketball", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/max_1200/ceb14a142255279.626322cf442da.jpg", title: "CBS Inside College Basketball", verdict: "like", status: "pending", tags: ["split-panels", "broadcast"], note: "CBS Inside College Basketball: split-panel composition, broadcast package framing/HUD. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-23", kind: "link", url: "https://www.behance.net/gallery/230262357/Football-Illustration-Posters", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/4b4a40230262357.6873ffbed56e5.png", title: "Football Illustration Posters", verdict: "like", status: "pending", tags: ["editorial", "duotone"], note: "Football Illustration Posters: editorial layout/grid, duotone color treatment. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-24", kind: "link", url: "https://www.behance.net/gallery/231072943/Random-Football-Illustrations", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/30b28a231072943.6882349eab79a.png", title: "Random Football Illustrations", verdict: "like", status: "pending", tags: ["editorial", "hero-cutout"], note: "Random Football Illustrations: editorial layout/grid, player cutout hero over graphic field. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-25", kind: "link", url: "https://www.behance.net/gallery/85112819/Qatar-2022", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/max_1200/6dedcd85112819.5d71af54e0bc2.jpg", title: "Qatar 2022 editorial identity", verdict: "like", status: "pending", tags: ["crest-payoff", "editorial"], note: "Qatar 2022 editorial identity: crest/logo payoff ending, editorial layout/grid. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-26", kind: "link", url: "https://www.behance.net/gallery/235206811/SPORTS-GRAPHICS-202425", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/max_808/e139ba235206811.Y3JvcCwxOTQyLDE1MTksMzgsMjg.png", title: "Sports Graphics 2024/25", verdict: "like", status: "pending", tags: ["color-takeover", "hero-cutout"], note: "Sports Graphics 2024/25: color takeover wash, player cutout hero over graphic field. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-27", kind: "link", url: "https://www.behance.net/gallery/124073031/EURO-2020-Posters", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/max_808/441c02124073031.Y3JvcCw5MzcsNzMzLDIzLDA.png", title: "EURO 2020 Posters", verdict: "like", status: "pending", tags: ["duotone", "editorial"], note: "EURO 2020 Posters: duotone color treatment, editorial layout/grid. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-28", kind: "link", url: "https://www.behance.net/gallery/157036301/World-Cup-2022-Content", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/1cb3dd157036301.63d18c0ba7e6d.png", title: "World Cup 2022 Content", verdict: "like", status: "pending", tags: ["hero-cutout", "freeze-explosion"], note: "World Cup 2022 Content: player cutout hero over graphic field, freeze explosion. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-29", kind: "link", url: "https://www.behance.net/gallery/207140979/Official-Football-Matchday-Designs-2022-2023-Season", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/max_808/ef6569207140979.Y3JvcCwyMjUwLDE3NTksMCwyMg.png", title: "Official Football Matchday Designs 2022-2023", verdict: "like", status: "pending", tags: ["contact-sheet", "split-panels"], note: "Official Football Matchday Designs 2022-2023: contact-sheet panel grid, split-panel composition. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-30", kind: "link", url: "https://www.behance.net/gallery/194775681/ESPN-NWSL-Graphics-Package", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/project_modules/1400/9fad26194775681.660213d58777a.jpg", title: "ESPN NWSL Graphics Package", verdict: "like", status: "pending", tags: ["broadcast", "hero-cutout"], note: "ESPN NWSL Graphics Package: broadcast package framing/HUD, player cutout hero over graphic field. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-31", kind: "link", url: "https://www.behance.net/search/users/sports%20jersey%20design%20soccer", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/808_webp/345aef241804375.Y3JvcCwxNTkyLDEyNDYsMTEsMA.jpg", title: "College Commitment Edit Sports Graphic", verdict: "like", status: "pending", tags: ["contact-sheet", "editorial"], note: "College Commitment Edit Sports Graphic: contact-sheet panel grid, editorial layout/grid. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-32", kind: "link", url: "https://www.behance.net/search/users/matchday%20graphics", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/808_webp/1ca231187700153.Y3JvcCw4MDgsNjMyLDAsMA.png", title: "Matchday Graphics portfolio grid", verdict: "like", status: "pending", tags: ["contact-sheet", "strobe"], note: "Matchday Graphics portfolio grid: contact-sheet panel grid, strobe flash cuts. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-33", kind: "link", url: "https://www.behance.net/maxirosales", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/max_808_webp/84a9ee205122867.Y3JvcCwxMDgwLDg0NCwwLDI1MQ.jpg", title: "South American matchday graphics set", verdict: "like", status: "pending", tags: ["strobe", "split-panels"], note: "South American matchday graphics set: strobe flash cuts, split-panel composition. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-34", kind: "link", url: "https://www.behance.net/genilsonsouza", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/max_808_webp/9783f5164240895.Y3JvcCwxMDg2LDg1MCwxNTYsMA.png", title: "Brazilian football matchday set", verdict: "like", status: "pending", tags: ["parallax", "hero-cutout"], note: "Brazilian football matchday set: 2.5D parallax depth, player cutout hero over graphic field. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-35", kind: "link", url: "https://www.behance.net/bonnder", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/b8c2f2218194407.Y3JvcCw4MTAsNjMzLDAsMA.png", title: "Match Day graphics \u2014 Bonnder", verdict: "like", status: "pending", tags: ["tunnel", "crest-payoff"], note: "Match Day graphics \\u2014 Bonnder: photo/stadium tunnel depth, crest/logo payoff ending. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  { id: "seed-v2-36", kind: "link", url: "https://www.behance.net/adriengrct", storage_path: "", thumbnail: "https://mir-s3-cdn-cf.behance.net/projects/404/3fd0ad239853037.Y3JvcCwyNDI0LDE4OTYsMCww.jpg", title: "Matchday graphics \u2014 Adrien", verdict: "like", status: "pending", tags: ["trails", "parallax"], note: "Matchday graphics \\u2014 Adrien: motion trails, 2.5D parallax depth. No words in our reels; subject stays whole.", source: "seed-v2", organization_id: "", created_at: "2026-12-28T23:32:00.000Z" },
  {"id": "seed-v3-1", "kind": "link", "url": "https://www.behance.net/gallery/260501539", "storage_path": "", "thumbnail": "", "title": "RUSH", "verdict": "like", "status": "pending", "tags": ["speed-lines", "hero-cutout", "saturated-accent"], "note": "RUSH: speed/energy sports marketing, hero subject, saturated accent. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-2", "kind": "link", "url": "https://www.behance.net/gallery/260414831", "storage_path": "", "thumbnail": "", "title": "Kiss Cam", "verdict": "like", "status": "pending", "tags": ["broadcast", "split-panels", "hud-brackets"], "note": "Kiss Cam: stadium kiss-cam broadcast framing, split panels, HUD brackets. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-3", "kind": "link", "url": "https://www.behance.net/gallery/260326659", "storage_path": "", "thumbnail": "", "title": "Squash", "verdict": "like", "status": "pending", "tags": ["parallax", "action-trails", "dark-base"], "note": "Squash: squash action depth, motion trails, dark base. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-4", "kind": "link", "url": "https://www.behance.net/gallery/260297675", "storage_path": "", "thumbnail": "", "title": "EA FC25", "verdict": "like", "status": "pending", "tags": ["broadcast", "hero-cutout", "club-color-field"], "note": "EA FC25: game/broadcast football package, hero cutout, club-color field. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-5", "kind": "link", "url": "https://www.behance.net/gallery/260509939", "storage_path": "", "thumbnail": "", "title": "Showreel 2026", "verdict": "like", "status": "pending", "tags": ["rhythmic-cuts", "strobe-editorial", "music-driven"], "note": "Showreel 2026: showreel beat cutting, strobe editorial, music-driven pacing. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-6", "kind": "link", "url": "https://www.behance.net/gallery/260588943", "storage_path": "", "thumbnail": "", "title": "AFC", "verdict": "like", "status": "pending", "tags": ["hero-cutout", "crest-payoff", "broadcast"], "note": "AFC: club hero, crest payoff, broadcast framing. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-7", "kind": "link", "url": "https://www.behance.net/gallery/260543773", "storage_path": "", "thumbnail": "", "title": "Orebro Hockey", "verdict": "like", "status": "pending", "tags": ["dark-base", "glow", "action-trails"], "note": "Orebro Hockey: hockey dark base, rim glow, action trails. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-8", "kind": "link", "url": "https://www.behance.net/gallery/260561379", "storage_path": "", "thumbnail": "", "title": "News Sports Reels", "verdict": "like", "status": "pending", "tags": ["broadcast", "editorial-layout", "bars-stripes"], "note": "News Sports Reels: sports news reels, editorial bars/stripes system. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-9", "kind": "link", "url": "https://www.behance.net/gallery/260547421", "storage_path": "", "thumbnail": "", "title": "Al-Awda", "verdict": "like", "status": "pending", "tags": ["club-color-field", "hero-cutout", "crest-payoff"], "note": "Al-Awda: club-color field, hero cutout, crest payoff. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-10", "kind": "link", "url": "https://www.behance.net/gallery/260586987", "storage_path": "", "thumbnail": "", "title": "South United", "verdict": "like", "status": "pending", "tags": ["hero-cutout", "split-panels", "club-color-field"], "note": "South United: hero cutout, split panels, club colors. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-11", "kind": "link", "url": "https://www.behance.net/gallery/260599293", "storage_path": "", "thumbnail": "", "title": "Fitness FORCE", "verdict": "like", "status": "pending", "tags": ["dark-base", "saturated-accent", "punch-in"], "note": "Fitness FORCE: fitness dark base, saturated accent, punch-in energy. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-12", "kind": "link", "url": "https://www.behance.net/gallery/260582587", "storage_path": "", "thumbnail": "", "title": "NEXPLAY", "verdict": "like", "status": "pending", "tags": ["gradient-field", "particles", "broadcast"], "note": "NEXPLAY: animated gradient field, particles, broadcast HUD. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-13", "kind": "link", "url": "https://www.behance.net/gallery/260583657", "storage_path": "", "thumbnail": "", "title": "Uniao 1919", "verdict": "like", "status": "pending", "tags": ["crest-payoff", "editorial-layout", "grain"], "note": "Uniao 1919: heritage crest payoff, editorial grid, grain. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-14", "kind": "link", "url": "https://www.behance.net/gallery/260597693", "storage_path": "", "thumbnail": "", "title": "We Beat", "verdict": "like", "status": "pending", "tags": ["rhythmic-cuts", "freeze-explosion", "hero-cutout"], "note": "We Beat: beat cuts, freeze explosion, hero cutout. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-15", "kind": "link", "url": "https://www.behance.net/gallery/260561449", "storage_path": "", "thumbnail": "", "title": "Football Carrousel", "verdict": "like", "status": "pending", "tags": ["contact-sheet", "split-panels", "editorial-layout"], "note": "Football Carrousel: carousel/contact-sheet panels, editorial layout. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-16", "kind": "link", "url": "https://www.behance.net/gallery/260560293", "storage_path": "", "thumbnail": "", "title": "Al Ahly", "verdict": "like", "status": "pending", "tags": ["club-color-field", "hero-cutout", "crest-payoff"], "note": "Al Ahly: club-color takeover, hero, crest payoff. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-17", "kind": "link", "url": "https://www.behance.net/gallery/260515035", "storage_path": "", "thumbnail": "", "title": "S8UL", "verdict": "like", "status": "pending", "tags": ["dark-base", "glow", "strobe-editorial"], "note": "S8UL: esports dark base, glow, strobe editorial. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-18", "kind": "link", "url": "https://www.behance.net/gallery/260513837", "storage_path": "", "thumbnail": "", "title": "M-Scores", "verdict": "like", "status": "pending", "tags": ["broadcast", "hud-brackets", "bars-stripes"], "note": "M-Scores: score broadcast HUD, brackets, bars. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-19", "kind": "link", "url": "https://www.behance.net/gallery/260176703", "storage_path": "", "thumbnail": "", "title": "NFL Pro", "verdict": "like", "status": "pending", "tags": ["broadcast", "hero-cutout", "dark-base"], "note": "NFL Pro: NFL broadcast hero, dark base, HUD. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-20", "kind": "link", "url": "https://www.behance.net/gallery/260472349", "storage_path": "", "thumbnail": "", "title": "Patika", "verdict": "like", "status": "pending", "tags": ["editorial-layout", "duotone", "hero-cutout"], "note": "Patika: editorial duotone hero composition. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-21", "kind": "link", "url": "https://www.behance.net/gallery/168211843", "storage_path": "", "thumbnail": "https://mir-s3-cdn-cf.behance.net/project_modules/1400_webp/fac95c168211843.64369b26ab576.png", "title": "Salomon XT-6", "verdict": "like", "status": "pending", "tags": ["product-hero", "macro-texture", "cinematic-buildup"], "note": "Salomon XT-6: APPROVED-CANDIDATE (Mati picked): CGI product hero, macro material texture, terrain/atmosphere, slow push, premium sportswear campaign. Translate: subject/product center hero, texture fills, no words.. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-22", "kind": "link", "url": "https://www.behance.net/gallery/252226327", "storage_path": "", "thumbnail": "", "title": "NFF x Nike Home + Away Kit", "verdict": "like", "status": "pending", "tags": ["nike", "dark-base", "smoke", "colorama", "crest-payoff"], "note": "NFF x Nike Home + Away Kit: APPROVED-CANDIDATE (Mati picked): twin colorway beat sheet, black base, center symmetry, smoke double-exposure, blur+Colorama fringes, streamline arcs, grids, floating kit hero, logo blur-out. No words: HUD ticks/numerals only.. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
  {"id": "seed-v3-23", "kind": "link", "url": "https://www.behance.net/gallery/240754143", "storage_path": "", "thumbnail": "", "title": "JAHA Motion Toolkit", "verdict": "like", "status": "pending", "tags": ["motion-toolkit", "editorial-layout", "rhythmic-cuts", "music-driven"], "note": "JAHA Motion Toolkit: APPROVED-CANDIDATE (Mati picked): motion toolkit system, modular graphic devices, music-driven cuts, editorial type->geometry. Reusable template grammar.. Latest Behance sports marketing / After Effects. No words in our reels; subject stays whole; incorporate Mati source images/video.", "source": "seed-v3", "organization_id": "", "created_at": "2026-12-28T23:46:00.000Z"},
]

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, "") } catch { return "link" }
}

// Hover-play preview (Mati 2026-12-28): Remotion animations must PLAY on
// hover. Animated preview (Mux animated.gif) swaps in over the poster;
// uploaded videos play muted/looped; poster fallback always underneath.
function RefPreview({ item, signedUrl }: { item: ReferenceItem; signedUrl?: string }) {
  const [hover, setHover] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const box: React.CSSProperties = { position: "relative", height: 180, overflow: "hidden", background: "#000" }
  const fill: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover", display: "block", pointerEvents: "none" }
  const enter = () => { setHover(true); videoRef.current?.play().catch(() => {}) }
  const leave = () => { setHover(false); videoRef.current?.pause() }
  let inner: React.ReactNode = null
  if (item.kind === "video" && signedUrl) {
    inner = <video ref={videoRef} src={signedUrl} muted loop playsInline preload="metadata" style={fill} />
  } else if (item.animated || item.thumbnail) {
    inner = <>
      {item.thumbnail && <img src={item.thumbnail} alt={item.title} loading="lazy" style={fill} />}
      {hover && item.animated && <img src={item.animated} alt="" style={{ ...fill, position: "absolute", inset: 0 }} />}
    </>
  } else if (item.kind === "image" && signedUrl) {
    inner = <img src={signedUrl} alt={item.title} style={fill} />
  }
  if (!inner) return null
  const badge = (item.animated || item.kind === "video") && !hover
    ? <span style={{ position: "absolute", right: 8, bottom: 8, background: BLUE, color: "#fff", borderRadius: 999, padding: "4px 12px", fontSize: 12, fontWeight: 800, pointerEvents: "none" }}>Hover to play</span>
    : null
  const content = <div style={box} onMouseEnter={enter} onMouseLeave={leave} onTouchStart={enter}>{inner}{badge}</div>
  return item.url
    ? <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "block", textDecoration: "none" }}>{content}</a>
    : content
}

export default function References({ organizationId }: { organizationId: string }) {
  const [items, setItems] = useState<ReferenceItem[]>([])
  const [signed, setSigned] = useState<Record<string, string>>({})
  const [url, setUrl] = useState("")
  const [note, setNote] = useState("")
  const [verdict, setVerdict] = useState<"like" | "hate">("like")
  const [filter, setFilter] = useState<"pending" | "approved" | "rejected" | "all">("pending")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("")
  const [userId, setUserId] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)

  const libraryPath = userId ? `references/${userId}/library.json` : ""

  const save = useCallback(async (next: ReferenceItem[], uid: string) => {
    const path = `references/${uid}/library.json`
    // Bucket has insert/select/delete policies (no update): delete + insert.
    await supabase!.storage.from(BUCKET).remove([path])
    const blob = new Blob([JSON.stringify({ version: 1, references: next }, null, 2)], { type: "application/json" })
    const { error } = await supabase!.storage.from(BUCKET).upload(path, blob, { contentType: "application/json", upsert: false })
    if (error) throw error
  }, [])

  const load = useCallback(async () => {
    const { data: session } = await supabase!.auth.getSession()
    const uid = session?.session?.user?.id ?? ""
    setUserId(uid)
    if (!uid) { setStatus("Sign in to see references."); return }
    const { data, error } = await supabase!.storage.from(BUCKET).download(`references/${uid}/library.json`)
    let list: ReferenceItem[] = []
    if (!error && data) {
      try { list = (JSON.parse(await data.text()).references ?? []) as ReferenceItem[] } catch { list = [] }
    }
    const seedById = new Map([SEED, ...PENDING_SEEDS].map((i) => [i.id, i]))
    // Repair seeded entries in-place (2026-12-28): distinct project URL +
    // written style note per reference; preserve his status/verdict/note.
    let repaired = false
    list = list.map((i) => {
      const seed = seedById.get(i.id)
      if (!seed) return i
      const next = { ...i, url: seed.url, title: seed.title, tags: seed.tags, thumbnail: i.thumbnail || seed.thumbnail, animated: i.animated || seed.animated, note: i.note || seed.note }
      if (JSON.stringify(next) !== JSON.stringify(i)) repaired = true
      return next
    })
    const have = new Set(list.map((i) => i.id))
    const fresh = [SEED, ...PENDING_SEEDS].filter((i) => !have.has(i.id))
    if (fresh.length || repaired) {
      list = [...list, ...fresh]
      try { await save(list, uid) } catch { /* seeds show even if first write fails */ }
    }
    setItems(list)
    const uploads = list.filter((i) => i.storage_path)
    if (uploads.length) {
      const { data: urls } = await supabase!.storage.from(BUCKET).createSignedUrls(uploads.map((i) => i.storage_path), 3600)
      const map: Record<string, string> = {}
      ;(urls ?? []).forEach((u, idx) => { if (u.signedUrl) map[uploads[idx].id] = u.signedUrl })
      setSigned(map)
    }
  }, [save])

  useEffect(() => { void load() }, [load])

  async function addLink() {
    const clean = url.trim()
    if (!/^https?:\/\//.test(clean)) { setStatus("Paste a full link first (https://…)."); return }
    if (items.some((i) => i.url === clean)) { setStatus("That link is already in References."); return }
    setBusy(true)
    try {
      const item: ReferenceItem = {
        id: crypto.randomUUID(), kind: "link", url: clean, storage_path: "",
        title: hostOf(clean), verdict, note: note.trim(), source: "platform",
        organization_id: organizationId, created_at: new Date().toISOString(),
      }
      const next = [item, ...items]
      await save(next, userId); setItems(next); setUrl(""); setNote("")
      setStatus(verdict === "like" ? "Saved as Like — the engine learns from this." : "Saved as Hate — the engine avoids this.")
    } catch (e) { setStatus(e instanceof Error ? e.message : "Save failed.") } finally { setBusy(false) }
  }

  async function addFiles(files: File[]) {
    if (!files.length) return
    setBusy(true)
    try {
      const added: ReferenceItem[] = []
      for (const file of files.slice(0, 10)) {
        const isVideo = file.type.startsWith("video/")
        if (!isVideo && !file.type.startsWith("image/")) continue
        const ext = (file.name.split(".").pop() || (isVideo ? "mp4" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"
        const path = `references/${userId}/files/${crypto.randomUUID()}.${ext}`
        const { error } = await supabase!.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false })
        if (error) throw error
        added.push({
          id: crypto.randomUUID(), kind: isVideo ? "video" : "image", url: "", storage_path: path,
          title: file.name, verdict, note: note.trim(), source: "platform",
          organization_id: organizationId, created_at: new Date().toISOString(),
        })
      }
      if (!added.length) { setStatus("Choose image or video files."); return }
      const next = [...added, ...items]
      await save(next, userId); setItems(next); setNote("")
      setStatus(`Saved ${added.length} reference(s) as ${verdict === "like" ? "Like" : "Hate"}.`)
      void load()
    } catch (e) { setStatus(e instanceof Error ? e.message : "Upload failed.") } finally { setBusy(false) }
  }

  async function decide(item: ReferenceItem, status: "approved" | "rejected") {
    const next = items.map((i) => i.id === item.id ? { ...i, status, verdict: (status === "approved" ? "like" : "hate") as "like" | "hate" } : i)
    setItems(next)
    try { await save(next, userId); setStatus(status === "approved" ? "Approved — this now steers renders." : "Rejected — excluded from renders.") }
    catch (e) { setStatus(e instanceof Error ? e.message : "Save failed.") }
  }

  async function remove(item: ReferenceItem) {
    setBusy(true)
    try {
      const next = items.filter((i) => i.id !== item.id)
      await save(next, userId); setItems(next)
      if (item.storage_path) await supabase!.storage.from(BUCKET).remove([item.storage_path])
      setStatus("Reference deleted.")
    } catch (e) { setStatus(e instanceof Error ? e.message : "Delete failed.") } finally { setBusy(false) }
  }

  const shown = items.filter((i) => filter === "all" ? true : (i.status ?? "approved") === filter)
  const likes = items.filter((i) => (i.status ?? "approved") === "approved").length
  const pending = items.filter((i) => i.status === "pending").length
  const btn = (active: boolean): React.CSSProperties => ({
    background: active ? BLUE : "#fff", color: active ? "#fff" : BLUE,
    border: `2px solid ${BLUE}`, borderRadius: 12, padding: "12px 20px",
    fontSize: 16, fontWeight: 800, cursor: "pointer",
  })

  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 16, padding: 20, margin: "24px 0" }}>
      <h2 style={{ marginTop: 0 }}>References</h2>
      <p style={{ opacity: .85 }}>Show the platform what you like — and what you hate. Every reference teaches the engine your taste, so renders get approved against this library, not by you watching every cut. {pending} waiting for your tap · {likes} approved steering renders</p>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" style={btn(verdict === "like")} onClick={() => setVerdict("like")}>Like</button>
        <button type="button" style={{ ...btn(verdict === "hate"), background: verdict === "hate" ? "#dc2626" : "#fff", color: verdict === "hate" ? "#fff" : "#dc2626", borderColor: "#dc2626" }} onClick={() => setVerdict("hate")}>Hate</button>
        <input aria-label="Reference link" placeholder="Paste a link — Behance, Instagram, YouTube, anywhere" value={url}
          onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void addLink() }}
          style={{ flex: "1 1 320px", borderRadius: 12, padding: 14, fontSize: 16 }} />
        <button type="button" disabled={busy} onClick={() => void addLink()} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 12, padding: "14px 24px", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>Add link</button>
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 12, padding: "14px 24px", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>Upload image / video</button>
        <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden
          onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.currentTarget.value = "" }} />
      </div>
      <input aria-label="Note" placeholder="Optional note — what exactly do you like / hate about it?" value={note}
        onChange={(e) => setNote(e.target.value)} style={{ width: "100%", marginTop: 12, borderRadius: 12, padding: 14, fontSize: 16, boxSizing: "border-box" }} />
      {status && <p role="status">{status}</p>}

      <div style={{ display: "flex", gap: 10, margin: "18px 0 12px", flexWrap: "wrap" }}>
        {(["pending", "approved", "rejected", "all"] as const).map((f) => (
          <button key={f} type="button" style={btn(filter === f)} onClick={() => setFilter(f)}>
            {f === "all" ? `All (${items.length})` : f === "pending" ? `Approve these (${pending})` : f === "approved" ? `Approved (${likes})` : `Rejected (${items.filter((i) => i.status === "rejected").length})`}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(240px,1fr))", gap: 16 }}>
        {shown.map((item) => (
          <div key={item.id} style={{ border: `2px solid ${item.verdict === "like" ? BLUE : "#dc2626"}`, borderRadius: 14, overflow: "hidden" }}>
            <RefPreview item={item} signedUrl={signed[item.id]} />
            {item.kind === "link" && !item.thumbnail && !item.animated && (
              <a href={item.url} target="_blank" rel="noreferrer" style={{ display: "flex", height: 180, alignItems: "center", justifyContent: "center", background: BLUE, color: "#fff", fontWeight: 800, fontSize: 20, textDecoration: "none", padding: 16, textAlign: "center" }}>
                {hostOf(item.url)} ↗
              </a>
            )}
            <div style={{ padding: 14 }}>
              <strong>{item.status === "pending" ? "Pending" : item.status === "rejected" ? "Rejected" : "Approved"}</strong>{item.tags?.length ? <div style={{ opacity: .8, fontSize: 13 }}>{item.tags.join(" · ")}</div> : null}
              <div style={{ wordBreak: "break-word", margin: "6px 0" }}>{item.title}</div>
              {item.note && <p style={{ opacity: .85, margin: "6px 0" }}>{item.note}</p>}
              <small style={{ opacity: .7 }}>{item.source} · {new Date(item.created_at).toLocaleDateString()}</small>
              <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                {item.status === "pending" && <>
                  <button type="button" onClick={() => void decide(item, "approved")} style={{ background: BLUE, color: "#fff", border: "none", borderRadius: 10, padding: "12px 20px", fontWeight: 800, fontSize: 16, cursor: "pointer" }}>Approve</button>
                  <button type="button" onClick={() => void decide(item, "rejected")} style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 10, padding: "12px 20px", fontWeight: 800, fontSize: 16, cursor: "pointer" }}>Reject</button>
                </>}
                <button type="button" disabled={busy} onClick={() => void remove(item)}
                  style={{ background: "#dc2626", color: "#fff", border: "none", borderRadius: 10, padding: "10px 18px", fontWeight: 800, cursor: "pointer" }}>Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {!shown.length && <p>No references here yet — paste the first link above.</p>}
      <p style={{ opacity: .7, fontSize: 13 }}>Stored per workspace in the platform ({BUCKET}/{libraryPath || "references/<user>/library.json"}). The engine and daily scrape read/write the same library — see docs/references.md.</p>
    </div>
  )
}
