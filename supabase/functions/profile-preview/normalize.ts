// Four scrapers, one shape. `profile` goes to the page; `media` (the source links) stays on the server.
// deno-lint-ignore-file no-explicit-any
export type Platform = "instagram" | "tiktok" | "facebook" | "youtube"
export type Item = { video: boolean; clip: boolean; wide: boolean; caption: string; at: string | null; likes: number | null; comments: number | null; extra?: boolean }
export type Media = { avatar: string; items: { image: string; clip: string }[] }
export type Profile = { name: string; handle: string; bio: string; followers: number | null; posts: number | null; items: Item[] }

const MOST = 12, EXTRAS = 8
const s = (v: any, max = 600) => typeof v === "string" ? v.slice(0, max) : ""
const n = (v: any) => typeof v === "number" && v >= 0 ? v : null
const day = (v: any) => { const d = new Date(v); return v && !isNaN(+d) ? d.toISOString() : null }

export function request(platform: Platform, handle: string): { actor: string; input: unknown } {
  if (platform === "instagram") return { actor: "apify~instagram-profile-scraper", input: { usernames: [handle] } }
  if (platform === "tiktok") return { actor: "clockworks~tiktok-profile-scraper", input: { profiles: [handle], resultsPerPage: 9, profileSorting: "latest", excludePinnedPosts: false, shouldDownloadVideos: true, shouldDownloadCovers: false } }
  if (platform === "facebook") return { actor: "apify~facebook-posts-scraper", input: { startUrls: [{ url: `https://www.facebook.com/${handle}` }], resultsLimit: MOST } }
  return { actor: "streamers~youtube-channel-scraper", input: { startUrls: [{ url: `https://www.youtube.com/@${handle}` }], maxResults: 9, maxResultsShorts: 3, maxResultStreams: 0 } }
}

/** A handle from "@name", "name" or a full link. Empty when it cannot be one. */
export function cleanHandle(platform: Platform, raw: string): string {
  let h = raw.trim()
  const link = h.match(/^(?:https?:\/\/)?(?:[a-z-]+\.)*(?:instagram|tiktok|facebook|fb|youtube)\.com\/(.+)$/i)
  if (link) h = link[1].replace(/^(?:c|user|channel)\//i, "").split(/[/?#]/)[0]
  h = h.replace(/^@/, "")
  const ok = platform === "facebook" ? /^[\p{L}\p{N}.\-]{2,80}$/u : platform === "youtube" ? /^[\p{L}\p{N}._\-]{2,80}$/u : /^[A-Za-z0-9._]{1,40}$/
  return ok.test(h) ? h : ""
}

// YouTube only says "3 weeks ago".
export function ago(v: any, now = Date.now()): string | null {
  const m = typeof v === "string" && v.match(/(\d+)\s+(minute|hour|day|week|month|year)/)
  if (!m) return day(v)
  const ms = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[m[2]]!
  return new Date(now - Number(m[1]) * ms).toISOString()
}

export function normalize(platform: Platform, handle: string, rows: any[]): { profile: Profile; media: Media } | { error: string } {
  const gone = { error: "We couldn't find that profile. Check the spelling and the platform." }
  const closed = { error: "That profile is private, so there is nothing public to work with." }
  const empty = { error: "That profile has no public posts to work with." }
  if (!Array.isArray(rows) || !rows.length) return gone
  const items: Item[] = [], media: Media["items"] = [], extras: [Item, Media["items"][0]][] = []
  const add = (i: Item, image: string, clip = "") => { if (image && items.length < MOST) { items.push({ ...i, clip: !!clip }); media.push({ image, clip }) } }
  let profile: Omit<Profile, "items">, avatar = ""

  if (platform === "instagram") {
    const p = rows[0]
    if (!p.username || p.error) return gone
    if (p.private) return closed
    profile = { name: s(p.fullName, 100) || handle, handle: s(p.username, 100), bio: s(p.biography, 300), followers: n(p.followersCount), posts: n(p.postsCount) }
    avatar = s(p.profilePicUrlHD || p.profilePicUrl, 3000)
    for (const x of p.latestPosts || []) {
      const base: Item = { video: x.type === "Video", clip: false, wide: x.dimensionsWidth > x.dimensionsHeight, caption: s(x.caption), at: day(x.timestamp), likes: n(x.likesCount), comments: n(x.commentsCount) }
      add(base, s(x.displayUrl, 3000), s(x.videoUrl, 3000))
      // The rest of a carousel: photos they posted that the grid never shows.
      for (const c of (x.childPosts || []).slice(1, 4)) if (c.displayUrl && c.type !== "Video") extras.push([{ ...base, video: false, extra: true, wide: c.dimensionsWidth > c.dimensionsHeight }, { image: s(c.displayUrl, 3000), clip: "" }])
    }
  } else if (platform === "tiktok") {
    const a = rows[0].authorMeta
    if (!a || rows[0].error) return gone
    if (a.privateAccount) return closed
    profile = { name: s(a.nickName, 100) || handle, handle: s(a.name, 100) || handle, bio: s(a.signature, 300), followers: n(a.fans), posts: n(a.video) }
    avatar = s(a.avatar || a.originalAvatarUrl, 3000)
    for (const x of rows) if (x.videoMeta) add({ video: true, clip: false, wide: x.videoMeta.width > x.videoMeta.height, caption: s(x.text), at: day(x.createTimeISO), likes: n(x.diggCount), comments: n(x.commentCount) }, s(x.videoMeta.coverUrl || x.videoMeta.originalCoverUrl, 3000), s(x.mediaUrls?.[0], 3000))
  } else if (platform === "facebook") {
    const real = rows.filter((x) => x.user || x.pageName)
    if (!real.length) return gone
    const u = real[0].user || {}
    profile = { name: s(u.name, 100) || handle, handle, bio: "", followers: null, posts: null }
    avatar = s(u.profilePic, 3000)
    for (const x of real) {
      const shots = (x.media || []).map((m: any) => ({ image: s(m.photo_image?.uri || m.image?.uri || m.thumbnailImage?.uri || m.thumbnail, 3000), clip: s(m.videoDeliveryLegacyFields?.browser_native_sd_url || m.videoDeliveryLegacyFields?.browser_native_hd_url, 3000), wide: (m.photo_image?.width ?? m.width ?? 0) > (m.photo_image?.height ?? m.height ?? 0), video: m.__typename === "Video" })).filter((m: any) => m.image)
      if (!shots.length) continue
      const base: Item = { video: shots[0].video, clip: false, wide: shots[0].wide, caption: s(x.text), at: day(x.time), likes: n(x.likes), comments: n(x.comments) }
      add(base, shots[0].image, shots[0].clip)
      for (const m of shots.slice(1, 4)) if (!m.video) extras.push([{ ...base, video: false, extra: true, wide: m.wide }, { image: m.image, clip: "" }])
    }
  } else {
    const c = rows[0].aboutChannelInfo || rows[0]
    if (!rows[0].channelName) return gone
    profile = { name: s(rows[0].channelName, 100), handle: s(c.channelUsername, 100) || handle, bio: s(c.channelDescription, 300), followers: n(c.numberOfSubscribers), posts: n(c.channelTotalVideos) }
    avatar = s(c.channelAvatarUrl, 3000).replace(/=s\d+-/, "=s240-")
    for (const x of rows) if (x.id && x.title) add({ video: true, clip: false, wide: x.type !== "shorts" && x.type !== "short", caption: s(x.title), at: ago(x.date), likes: null, comments: null }, s(x.thumbnailUrl, 3000))
  }
  if (!items.length) return empty
  for (const [i, m] of extras.slice(0, EXTRAS)) { items.push(i); media.push(m) }
  return { profile: { ...profile, items }, media: { avatar, items: media } }
}

// The picture route only ever fetches from the platforms' own image hosts.
const HOSTS = ["cdninstagram.com", "fbcdn.net", "tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "ytimg.com", "googleusercontent.com", "ggpht.com", "api.apify.com"]
export function allowed(link: string): boolean {
  try { const u = new URL(link); return u.protocol === "https:" && HOSTS.some((h) => u.hostname === h || u.hostname.endsWith("." + h)) } catch { return false }
}
