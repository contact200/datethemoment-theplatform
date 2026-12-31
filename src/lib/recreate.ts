import { supabase } from "./supabase"

// Shared by Reverse Engineer and Create an Ad.
export const PREVIEWS = import.meta.env.VITE_SUPABASE_URL + "/storage/v1/object/public/dtm-socialmedia-video-public/archive-previews/"

export async function call(path: string, body?: unknown) {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } }
  const r = await fetch("/.netlify/functions/" + path, { method: body ? "POST" : "GET", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token ?? "") }, body: body ? JSON.stringify(body) : undefined })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || "Something went wrong. Try again.")
  return d
}
export async function madeFiles(batch: string): Promise<string[]> {
  const { data } = await supabase!.storage.from("dtm-socialmedia-video-public").list("archive-previews/" + batch, { limit: 20 })
  return (data ?? []).filter((f) => f.name.endsWith(".mp4")).map((f) => f.name.slice(0, -4)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}
const extension = (name: string, fallback: string) => (name.split(".").pop() || fallback).toLowerCase().replace(/[^a-z0-9]/g, "")
export async function uploadReference(file: File) {
  const { data } = await supabase!.auth.getUser()
  const path = `${data.user!.id}/reference/${crypto.randomUUID()}.${extension(file.name, "mp4")}`
  const { error } = await supabase!.storage.from("dtm-uploads").upload(path, file, { contentType: file.type || "video/mp4", upsert: false })
  if (error) throw error
  return "upload:" + path
}
export async function uploadPhotos(photos: File[], say: (text: string) => void) {
  const paths: string[] = []
  for (const p of photos.slice(0, 60)) {
    say(`Uploading photo ${paths.length + 1} of ${Math.min(photos.length, 60)}…`)
    const path = `photo-reels/${crypto.randomUUID()}.${extension(p.name, "jpg")}`
    const { error } = await supabase!.storage.from("dtm-uploads").upload(path, p, { contentType: p.type || "image/jpeg", upsert: false })
    if (error) throw error
    paths.push(path)
  }
  return paths
}
