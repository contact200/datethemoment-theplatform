import { useEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties } from "react"
import { Play, Shuffle } from "lucide-react"
import { clubColor, gaps, LABEL, plan, short, study, week, type Post, type Profile, type Seen } from "./lib/profilePreview"

// Draws the comparison: the profile as it is, and the same photos and videos in our styles.
type Source = (what: string) => string
type Scene = { src: Source; seen: Seen[]; profile: Profile; color: string }

function pixels(url: string, size: number): Promise<{ data: Uint8ClampedArray; w: number; h: number } | null> {
  return new Promise((done) => {
    const im = new Image(), timer = setTimeout(() => done(null), 20000)
    im.crossOrigin = "anonymous"
    im.onerror = () => { clearTimeout(timer); done(null) }
    im.onload = () => {
      clearTimeout(timer)
      const s = size / Math.max(im.naturalWidth, im.naturalHeight), w = Math.max(8, Math.round(im.naturalWidth * s)), h = Math.max(8, Math.round(im.naturalHeight * s))
      const c = document.createElement("canvas"); c.width = w; c.height = h
      const g = c.getContext("2d", { willReadFrequently: true })
      if (!g) return done(null)
      g.drawImage(im, 0, 0, w, h)
      try { done({ data: g.getImageData(0, 0, w, h).data, w, h }) } catch { done(null) }
    }
    im.src = url
  })
}

/** Runs while the element is on screen, and not at all for people who turned motion off. */
function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null), [on, setOn] = useState(false)
  useEffect(() => {
    if (!ref.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const o = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: .35 })
    o.observe(ref.current); return () => o.disconnect()
  }, [])
  return [ref, on] as const
}

const Pic = ({ n, s, zoom = 1, className = "", style }: { n: number; s: Scene; zoom?: number; className?: string; style?: CSSProperties }) => {
  const at = s.seen[n]
  const where = `${(at.x * 100).toFixed(1)}% ${(at.y * 100).toFixed(1)}%`
  return <span className={"pp-pic " + className} style={{ backgroundImage: `url("${s.src("i" + n)}")`, backgroundPosition: where, transformOrigin: where, scale: zoom === 1 ? undefined : String(zoom), ...style }} />
}
// Words grow until they fill the width, so short ones are huge and long ones still fit.
const fit = (text: string, width: number, ratio: number, most: number) => `${Math.min(most, width / (Math.max(...text.split("\n").map((l) => l.length)) * ratio)).toFixed(1)}cqw`
const stack = (word: string) => { const w = word.split(" "); return w.length < 2 ? word : w.length === 2 ? w.join("\n") : [w.slice(0, Math.ceil(w.length / 2)).join(" "), w.slice(Math.ceil(w.length / 2)).join(" ")].join("\n") }
const Mark = ({ s }: { s: Scene }) => <span className="pp-mark"><i style={{ backgroundImage: `url("${s.src("avatar")}")` }} /><b>{s.profile.name}</b></span>

// Their clip, recut: jumps through the clip on a beat, punches in, and lands the words one by one.
function Reel({ post, s }: { post: Post; s: Scene }) {
  const [box, on] = useOnScreen<HTMLDivElement>(), film = useRef<HTMLVideoElement>(null)
  const [cut, setCut] = useState(0), [broken, setBroken] = useState(false)
  const real = post.clip !== null && !broken
  useEffect(() => {
    const v = film.current
    if (!on) { v?.pause(); return }
    void v?.play().catch(() => {})
    const t = setInterval(() => setCut((c) => {
      if (v && v.duration > 4 && !v.seeking) v.currentTime = .3 + ((c + 1) * .382 % 1) * (v.duration - 2)
      return c + 1
    }), real ? 1250 : 900)
    return () => clearInterval(t)
  }, [on, real])
  // Two beats with words, two where the footage speaks.
  const beat = cut % 4, say = beat % 2 ? "" : stack(post.word)
  return <div className={`pp-reel beat-${beat}`} ref={box}>
    {real ? <video ref={film} className="pp-film" src={s.src("c" + post.clip)} poster={s.src("i" + post.clip)} muted loop playsInline preload="metadata" onError={() => setBroken(true)} />
      : <Pic key={cut} n={post.photos[cut % post.photos.length]} s={s} className="pp-push" />}
    {beat === 2 && <span className="pp-tint" />}
    <i className="pp-flash" key={"f" + cut} />
    {say && <strong className="pp-say" key={"w" + cut} style={{ fontSize: fit(say, 86, .49, 38) }}>{say.split(/(\s)/).map((w, n) => n % 2 ? w : <span key={n} style={{ animationDelay: n * 70 + "ms" }}>{w}</span>)}</strong>}
    <span className="pp-bars"><i key={cut} /></span>
  </div>
}

function Art({ post, s }: { post: Post; s: Scene }) {
  const [a, b, c, d] = post.photos, big = stack(post.word)
  switch (post.design) {
    case "reel": return <Reel post={post} s={s} />
    case "poster": return <div className="pp-poster"><Pic n={a} s={s} zoom={1.12} /><span className="pp-shade" /><Mark s={s} /><strong style={{ fontSize: fit(big, 90, .49, 40) }}>{big}</strong></div>
    case "magazine": return <div className="pp-magazine"><header><b>{s.profile.name}</b></header><div><Pic n={a} s={s} /></div><strong style={{ fontSize: fit(post.word, 86, .41, 25) }}>{post.word}</strong>{post.line && <p>{post.line}</p>}</div>
    case "duotone": return <div className="pp-duotone"><Pic n={a} s={s} zoom={1.2} /><span className="pp-tint" /><div>{[0, 1, 2, 3].map((n) => <strong key={n} className={n === 2 ? "is-full" : ""} style={{ fontSize: fit(post.word, 94, .46, 27) }}>{post.word}</strong>)}</div></div>
    case "spot": {
      const at = s.seen[a], l = Math.min(40, Math.max(6, at.x * 100 - 27)), t = Math.min(26, Math.max(7, at.y * 100 - 32))
      return <div className="pp-spot"><Pic n={a} s={s} className="is-grey" /><Pic n={a} s={s} style={{ clipPath: `inset(${t}% ${100 - l - 54}% ${100 - t - 60}% ${l}%)` }} /><i style={{ left: l + "%", top: t + "%", width: "54%", height: "60%" }} /><strong style={{ fontSize: fit(post.word, 88, .5, 15) }}>{post.word}</strong></div>
    }
    case "echo": return <div className="pp-echo">{[0, 1, 2, 3, 4].map((n) => <span key={n} style={{ clipPath: `inset(0 ${80 - n * 20}% 0 ${n * 20}%)`, translate: `0 ${[4, -5, 0, 5, -4][n]}%` }}><Pic n={a} s={s} zoom={1.04 + (n % 2) * .05} /></span>)}<strong style={{ fontSize: fit(post.word, 88, .48, 24) }}>{post.word}</strong></div>
    case "split": return <div className="pp-split"><Pic n={a} s={s} className="is-top" zoom={1.1} /><Pic n={b} s={s} className="is-low" zoom={1.1} /><i /><strong style={{ fontSize: fit(post.word, 78, .47, 17) }}>{post.word}</strong></div>
    case "strip": return <div className="pp-strip"><div>{[a, b, c].map((n) => <span key={n}><Pic n={n} s={s} /></span>)}</div><strong style={{ fontSize: fit(post.word, 110, .47, 24) }}>{post.word}</strong></div>
    case "mosaic": return <div className="pp-mosaic">{[a, b, c, d].map((n) => <span key={n}><Pic n={n} s={s} zoom={1.15} /></span>)}<strong style={{ fontSize: fit(big, 46, .5, 15) }}>{big}</strong></div>
    default: return <div className="pp-type"><strong style={{ fontSize: fit(big, 88, .51, 36) }}>{big}</strong><div><Pic n={a} s={s} zoom={1.05} /></div><Mark s={s} /></div>
  }
}
const Tile = ({ post, s }: { post: Post; s: Scene }) => <div className="pp-tile" role="img" aria-label={`${LABEL[post.design]}: ${post.word}`}><Art post={post} s={s} /></div>

// Their post, exactly as posted.
function Original({ n, s, live = false }: { n: number; s: Scene; live?: boolean }) {
  const [box, on] = useOnScreen<HTMLDivElement>(), film = useRef<HTMLVideoElement>(null), item = s.profile.items[n]
  useEffect(() => { if (on) void film.current?.play().catch(() => {}); else film.current?.pause() }, [on])
  return <div className="pp-tile is-original" ref={box} role="img" aria-label={item.caption ? "Their post: " + item.caption.slice(0, 80) : "Their post"}>
    {live && item.clip ? <video ref={film} className="pp-film" src={s.src("c" + n)} poster={s.src("i" + n)} muted loop playsInline preload="metadata" />
      : <span className="pp-pic" style={{ backgroundImage: `url("${s.src("i" + n)}")` }} />}
    {item.video && !live && <Play className="pp-is-video" size={14} fill="currentColor" />}
  </div>
}

const Head = ({ s }: { s: Scene }) => <header className="pp-head"><i style={{ backgroundImage: `url("${s.src("avatar")}")` }} /><div><b>{s.profile.name}</b><small>@{s.profile.handle}{s.profile.followers !== null && <> · {short(s.profile.followers)} followers</>}</small></div></header>

export default function ProfilePosts({ profile, src }: { profile: Profile; src: Source }) {
  const [look, setLook] = useState<{ seen: Seen[]; color: string } | null>(null)
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9))
  useEffect(() => {
    let alive = true
    void (async () => {
      const [logo, ...pics] = await Promise.all([pixels(src("avatar"), 64), ...profile.items.map((_, n) => pixels(src("i" + n), 96))])
      if (alive) setLook({ color: clubColor(logo?.data ?? []), seen: pics.map((p) => p ? { ...study(p.data, p.w, p.h), ok: true } : { x: .5, y: .45, flat: 0, ok: false }) })
    })()
    return () => { alive = false }
  }, [profile, src])
  const posts = useMemo(() => look ? plan(profile, look.seen, seed) : [], [look, profile, seed])
  if (!look) return <p className="re-note" role="status">Redesigning their posts…</p>
  if (!posts.length) return <p className="re-gap">Their pictures could not be loaded. Use “Check again” to fetch fresh ones.</p>

  const s: Scene = { src, profile, ...look }
  const own = profile.items.map((_, n) => n).filter((n) => !profile.items[n].extra && look.seen[n].ok).slice(0, posts.length)
  const missing = gaps(profile)
  const isReel = (p: Post) => p.design === "reel" && p.clip !== null
  const pairs = [...posts.filter(isReel).slice(0, 2), ...posts.filter((p) => !isReel(p) && p.photos.length === 1)].slice(0, 4)
  return <div className="pp" style={{ "--club": look.color } as CSSProperties}>
    <section className="pp-sides">
      <figure><figcaption>What it is</figcaption><div className="pp-phone"><Head s={s} /><div className="pp-grid">{own.map((n) => <Original key={n} n={n} s={s} />)}</div></div></figure>
      <figure><figcaption>What it could be</figcaption><div className="pp-phone"><Head s={s} /><div className="pp-grid">{posts.map((p) => <Tile key={seed + p.key} post={p} s={s} />)}</div></div></figure>
    </section>
    <button className="btn is-quiet pp-again" onClick={() => setSeed((n) => n + 1)}><Shuffle size={17} /> Show another version</button>

    <section><h3>Same {pairs.some(isReel) ? "footage" : "photos"}, side by side</h3>
      <div className="pp-pairs">{pairs.map((p) => <div className="pp-pair" key={seed + p.key}><Original n={p.clip ?? p.photos[0]} s={s} live /><Tile post={p} s={s} /></div>)}</div></section>

    {missing.length > 0 && <section><h3>What it isn’t, yet</h3><ul className="pp-gaps">{missing.map((g) => <li key={g}>{g}</li>)}</ul></section>}

    <section><h3>What it should be, every week</h3>
      <div className="pp-week">{week(posts).map(({ day, post }) => <figure key={seed + day}><figcaption>{day}</figcaption><Tile post={post} s={s} /><small>{LABEL[post.design]}</small></figure>)}</div></section>
  </div>
}
