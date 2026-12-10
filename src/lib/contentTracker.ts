import { supabase } from './supabase'
export interface ContentTracker { total_files: number; total_segments: number; used_files: number; left_files: number }
export async function fetchContentTracker(): Promise<ContentTracker | null> {
  if (supabase == null) return null; const { data, error } = await supabase.from('content_tracker').select('total_files,total_segments,used_files,left_files').single()
  return error ? null : (data as ContentTracker)
}
