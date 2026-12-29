'use server'

import type { GuestSuggestion } from '@/components/GuestNameInput'
import { requireOrganizer } from '@/lib/organizer'
import { findGuests } from './find-guests'

/** Usuarios para «Nombre del invitado», mientras se escribe. */
export async function searchGuests(isTest: boolean, text: string): Promise<GuestSuggestion[]> {
  const supabase = await requireOrganizer()
  return findGuests(supabase, isTest === true, String(text).slice(0, 80))
}
