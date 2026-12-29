import { supabase } from "./supabase"

// Taste profile from APPROVED references only (pending/rejected excluded).
// PhotoReels passes this in dispatch notes; the motion engine weights effect
// selection (techniques), color and composition toward approved tags and
// away from rejected tags. See docs/references.md.
export async function fetchTasteProfile() {
  try {
    const { data: session } = await supabase!.auth.getSession()
    const uid = session?.session?.user?.id
    if (!uid) return null
    const { data, error } = await supabase!.storage.from("dtm-uploads").download(`references/${uid}/library.json`)
    if (error || !data) return null
    const refs = (JSON.parse(await data.text()).references ?? []) as Array<{ status?: string; verdict: string; tags?: string[]; url: string; note: string }>
    const count = (list: typeof refs) => {
      const m: Record<string, number> = {}
      list.forEach((r) => (r.tags ?? []).forEach((t) => { m[t] = (m[t] ?? 0) + 1 }))
      return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([tag, n]) => ({ tag, n }))
    }
    const approved = refs.filter((r) => (r.status ?? "approved") === "approved")
    const rejected = refs.filter((r) => r.status === "rejected")
    if (!approved.length && !rejected.length) return null
    return {
      approved_count: approved.length, rejected_count: rejected.length,
      techniques: count(approved), avoid: count(rejected),
      // flat lists too: engine accepts both shapes, never break on shape again
      tags: count(approved).map((x) => x.tag),
      avoid_tags: count(rejected).map((x) => x.tag),
      approved_urls: approved.map((r) => r.url).filter(Boolean).slice(0, 30),
      notes: approved.map((r) => r.note).filter(Boolean).slice(0, 20),
    }
  } catch { return null }
}

export const isMoodboard = (template: string) => template === "adobe_moodboard" || template.startsWith("moodboard_")

// Notes a moodboard render needs. Drive and direct uploads both use this,
// so the same style gets the same instructions whichever way footage came in.
export async function moodboardNotes(template: string): Promise<string | undefined> {
  if (!isMoodboard(template)) return undefined
  return JSON.stringify({
    template: template === "adobe_moodboard" ? template : template.replace("moodboard_", "").replace(/_/g, "-"),
    taste_profile: await fetchTasteProfile(),
  })
}
