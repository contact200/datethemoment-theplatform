// Profile Preview: turns what a club already posted into a plan for nine better posts.
// Nothing here draws. ProfilePosts.tsx does.
export type Item = { video: boolean; clip: boolean; wide: boolean; caption: string; at: string | null; likes: number | null; comments: number | null; extra?: boolean }
export type Profile = { name: string; handle: string; bio: string; followers: number | null; posts: number | null; items: Item[] }
/** What looking at a picture told us: where the subject is (0-1) and whether it is already a flyer. */
export type Seen = { x: number; y: number; flat: number; ok: boolean }
export type Design = "poster" | "magazine" | "duotone" | "spot" | "echo" | "split" | "strip" | "mosaic" | "type" | "reel"
export type Post = { key: string; design: Design; photos: number[]; clip: number | null; word: string; line: string }

const NEEDS: Record<Design, number> = { poster: 1, magazine: 1, duotone: 1, spot: 1, echo: 1, type: 1, reel: 1, split: 2, strip: 3, mosaic: 4 }
export const LABEL: Record<Design, string> = { poster: "Poster", magazine: "Magazine cover", duotone: "Club colors", spot: "Spotlight", echo: "Motion still", type: "Big word", reel: "Reel", split: "Two moments", strip: "Photo story", mosaic: "Collage" }

export function random(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const shuffle = <T,>(list: T[], r: () => number) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

// ---- words. Short, in the club's language, and never a claim we can't know is true (no scores, no names).
type Lang = "en" | "pl" | "es"
type Topic = "match" | "result" | "training" | "join" | "player" | "any"
const WORDS: Record<Lang, Record<Topic, string[]>> = {
  en: { match: ["matchday", "game on", "kick off"], result: ["full time", "the final whistle"], training: ["the work", "training night", "again tomorrow"], join: ["come play", "join us"], player: ["in the spotlight", "one of ours"], any: ["this is us", "one club", "our colors", "every week", "all in", "side by side", "more than a game", "home", "the next one", "together", "eyes up", "our people"] },
  pl: { match: ["dzień meczowy", "gramy", "pierwszy gwizdek"], result: ["koniec meczu", "ostatni gwizdek"], training: ["ciężka praca", "czas na trening", "jutro znowu"], join: ["zagraj z nami", "dołącz do nas"], player: ["w centrum uwagi", "nasza drużyna"], any: ["to my", "jeden klub", "nasze barwy", "co tydzień", "na całego", "ramię w ramię", "więcej niż gra", "u siebie", "następny mecz", "razem", "głowa do góry", "nasi ludzie"] },
  es: { match: ["día de partido", "a jugar", "arrancamos"], result: ["final del partido", "pitido final"], training: ["el trabajo", "a entrenar", "mañana otra vez"], join: ["ven a jugar", "únete"], player: ["protagonista", "de los nuestros"], any: ["somos nosotros", "un solo club", "nuestros colores", "cada semana", "con todo", "codo a codo", "más que un juego", "en casa", "el próximo", "en equipo", "cabeza arriba", "nuestra gente"] },
}
const TOPICS: [Exclude<Topic, "any">, RegExp][] = [
  ["join", /try-?\s?outs?|regist(er|ration)|sign[- ]?ups?\b|nab[oó]r|zapis(y|z)|rekrutacj|inscr[ií]p|pruebas/i],
  ["result", /final score|full[- ]?time|\bwon\b|\bwins?\b|victory|wygra|zwyci[eę]|wynik|victoria|ganamos|resultado/i],
  ["training", /training|practice|\bdrills?\b|trening|entren/i],
  ["player", /player of|birthday|welcome to|man of the match|mvp|urodzin|zawodnik|witamy|jugador|cumplea/i],
  ["match", /match\s?day|game\s?day|kick-?\s?off|\bvs?\.?\s|\bmatch\b|\bmecz|partido/i],
]
export const topicOf = (caption: string): Topic => TOPICS.find(([, re]) => re.test(caption))?.[0] ?? "any"
export function languageOf(captions: string[]): Lang {
  const all = " " + captions.join(" ").toLowerCase() + " "
  const count = (re: RegExp) => (all.match(re) || []).length
  const pl = count(/[ąęłśżźćń]|\b(jest|się|nasz|dla|oraz|mecz)\b/g), es = count(/[¡¿ñ]|\b(el|los|las|para|con|nuestro|partido)\b/g), en = count(/\b(the|and|our|for|with|this|you)\b/g)
  return pl > en && pl >= es && pl > 2 ? "pl" : es > en && es > 2 ? "es" : "en"
}
/** Their own first sentence, cleaned up for a design. Empty when there isn't a short one. */
export function firstLine(caption: string, most = 64): string {
  const clean = caption.replace(/https?:\/\/\S+/g, "").replace(/[#@][\p{L}\p{N}_.]+/gu, "").replace(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}|[\u{1F1E6}-\u{1F1FF}]/gu, "")
  const first = clean.split(/\n|(?<=[.!?])\s/).map((s) => s.replace(/\s+/g, " ").replace(/^[\s|•·:–—-]+|[\s|•·:–—-]+$/g, "")).find((s) => /[\p{L}]{3}/u.test(s)) || ""
  return first.length >= 12 && first.length <= most ? first : ""
}

// ---- which post becomes what
const SINGLE: Design[] = ["poster", "magazine", "duotone", "spot", "echo"], MULTI: Design[] = ["strip", "split", "mosaic"]
export function plan(profile: Profile, seen: Seen[], seed: number): Post[] {
  const r = random(seed), lang = languageOf(profile.items.map((i) => i.caption))
  const usable = profile.items.map((_, n) => n).filter((n) => seen[n]?.ok)
  const flyer = (n: number) => seen[n].flat > .5
  const clips = shuffle(usable.filter((n) => profile.items[n].clip), r)
  // Clean photos first, then video covers, then things that already have graphics on them.
  const rank = (n: number) => (flyer(n) ? 4 : 0) + (profile.items[n].video ? 2 : 0) + r()
  const photos = usable.filter((n) => !profile.items[n].video || !profile.items[n].clip).sort((a, b) => rank(a) - rank(b))

  // Up to four reels from their real clips; other videos lend their cover as a photo.
  // Without clips, one reel is cut from photos when there are plenty.
  const total = photos.length + clips.length, size = Math.min(9, Math.floor(total / 3) * 3) || total
  const reels = clips.slice(0, Math.min(size, photos.length >= 6 ? 3 : 4))
  const pool = [...photos, ...clips.slice(reels.length)]
  const designs: Design[] = []
  let left = pool.length
  const open = () => size - reels.length - designs.length
  if (!reels.length && left - 3 >= open() - 1 && open() > 0) { designs.push("reel"); left -= 3 }
  for (const d of shuffle(MULTI, r)) if (open() > 0 && left - NEEDS[d] >= open() - 1) { designs.push(d); left -= NEEDS[d] }
  const singles = shuffle(SINGLE, r)
  if (open() > 1) designs.push("type")
  for (let n = 0; open() > 0; n++) designs.push(singles[n % singles.length])

  const used = new Set<string>()
  const say = (topic: Topic) => {
    const word = [...shuffle(WORDS[lang][topic], r), ...shuffle(WORDS[lang].any, r)].find((w) => !used.has(w)) || WORDS[lang].any[0]
    used.add(word); return word
  }
  let next = 0
  // Designs that carry one strong subject take the cleanest photos.
  const order = [...designs].sort((a, b) => NEEDS[a] - NEEDS[b])
  const made: Post[] = order.map((design) => {
    const take = design === "reel" ? 3 : NEEDS[design]
    const ids = pool.slice(next, next + take); next += take
    const item = profile.items[ids[0]]
    return { key: design + ids.join("-"), design, photos: ids, clip: null, word: say(topicOf(item.caption)), line: firstLine(item.caption) }
  })
  for (const n of reels) made.push({ key: "reel" + n, design: "reel", photos: [n], clip: n, word: say(topicOf(profile.items[n].caption)), line: firstLine(profile.items[n].caption) })

  // Spread reels out so the grid has rhythm: never two next to each other when it can be helped.
  const moving = shuffle(made.filter((p) => p.design === "reel"), r), still = shuffle(made.filter((p) => p.design !== "reel"), r)
  const grid: Post[] = []
  const spots = moving.length <= 4 ? [1, 3, 8, 5] : []
  for (let n = 0; n < made.length; n++) grid.push((spots.includes(n) && moving.length ? moving.shift() : still.shift() ?? moving.shift())!)
  return grid
}

// ---- what the profile isn't doing yet. Counted, never guessed.
export function gaps(profile: Profile, now = Date.now()): string[] {
  const own = profile.items.filter((i) => !i.extra), out: string[] = []
  const times = own.map((i) => i.at && +new Date(i.at)).filter((t): t is number => !!t).sort((a, b) => b - a)
  const DAY = 864e5
  if (times.length) {
    const quiet = Math.floor((now - times[0]) / DAY)
    if (quiet >= 7) out.push(`${quiet} days since the last post`)
    const between = times.slice(1).map((t, n) => (times[n] - t) / DAY), longest = Math.floor(Math.max(0, ...between))
    if (longest >= 8 && longest > quiet) out.push(`A ${longest}-day gap between two recent posts`)
  }
  const hidden = profile.items.length - own.length
  if (hidden >= 2) out.push(`At least ${hidden} photos sit inside carousels and never got their own post`)
  const videos = own.filter((i) => i.video).length
  if (own.length >= 6 && videos <= own.length / 6) out.push(videos ? `Only ${videos} of the last ${own.length} posts ${videos === 1 ? "is" : "are"} video` : `No video in the last ${own.length} posts`)
  const silent = own.filter((i) => firstLine(i.caption, 2000) === "").length
  if (silent >= 2) out.push(`${silent} of the last ${own.length} posts have no real caption`)
  return out.slice(0, 4)
}

/** A week of these posts, mixed so no two days feel the same. */
export function week(posts: Post[]): { day: string; post: Post }[] {
  const days = posts.length >= 5 ? ["Mon", "Wed", "Fri", "Sat", "Sun"] : ["Wed", "Sat", "Sun"]
  const reels = posts.filter((p) => p.design === "reel"), rest = posts.filter((p) => p.design !== "reel")
  return days.flatMap((day, n) => { const post = (n % 2 ? reels.shift() ?? rest.shift() : rest.shift() ?? reels.shift()); return post ? [{ day, post }] : [] })
}

// ---- looking at pictures
/** data is RGBA for a w by h thumbnail. Finds the busy part, and how much of it is flat color like a flyer. */
export function study(data: ArrayLike<number>, w: number, h: number): Omit<Seen, "ok"> {
  let flat = 0, all = 0, sum = 0, sx = 0, sy = 0
  const grey = (x: number, y: number) => { const i = (y * w + x) * 4; return data[i] * .3 + data[i + 1] * .59 + data[i + 2] * .11 }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const e = Math.abs(grey(x + 1, y) - grey(x - 1, y)) + Math.abs(grey(x, y + 1) - grey(x, y - 1))
    all++; if (e < 1.5) flat++
    const center = 1 - .75 * Math.hypot((x / w - .5) * 1.3, (y / h - .5) * 1.1), weight = Math.max(0, e - 18) ** 1.3 * Math.max(.05, center)
    sum += weight; sx += weight * x; sy += weight * y
  }
  const keep = (v: number) => Math.min(.85, Math.max(.15, v))
  return { x: keep(sum ? sx / sum / w : .5), y: keep(sum ? sy / sum / h : .45), flat: flat / all }
}

/** The club's color, from its logo: the strongest real color, dark enough for white words. */
export function clubColor(data: ArrayLike<number>, fallback = "#1d4ed8"): string {
  const bins = new Map<number, [number, number, number, number]>()
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]], hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo
    if (a < 200 || c < 50 || c / hi < .35) continue
    const hue = (hi === r ? ((g - b) / c + 6) % 6 : hi === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60, key = Math.round(hue / 20) % 18
    const t = bins.get(key) || [0, 0, 0, 0]; bins.set(key, [t[0] + r * c, t[1] + g * c, t[2] + b * c, t[3] + c])
  }
  const best = [...bins.values()].sort((a, b) => b[3] - a[3])[0]
  if (!best || best[3] < data.length / 4 * 3) return fallback
  let rgb = best.slice(0, 3).map((v) => v / best[3])
  const light = (c: number[]) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= .03928 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }
  while (light(rgb) > .18) rgb = rgb.map((v) => v * .94)
  return "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")
}

export const PLATFORMS = [
  { id: "instagram", name: "Instagram", hint: "username" }, { id: "tiktok", name: "TikTok", hint: "username" },
  { id: "facebook", name: "Facebook", hint: "page name from the link" }, { id: "youtube", name: "YouTube", hint: "channel handle" },
] as const
export type Platform = (typeof PLATFORMS)[number]["id"]
/** A pasted link says which platform it is. */
export const platformOf = (text: string): Platform | null => { const m = text.match(/(?:^|\/\/|\.)(instagram|tiktok|facebook|fb|youtube)\.com\//i); return m ? (m[1].toLowerCase().replace(/^fb$/, "facebook") as Platform) : null }
export const short = (n: number) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e4 ? Math.round(n / 1e3) + "K" : n.toLocaleString("en-US")
