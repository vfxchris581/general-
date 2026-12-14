import type { LayoutKind, SavedLayout } from './types'

export const LAYOUT_KINDS: LayoutKind[] = [1, 2, 4, 8, 16]

/** CSS grid geometry for each layout. 8 uses one large tile plus seven small ones. */
export function gridGeometry(kind: LayoutKind): { columns: number; rows: number; featured: boolean } {
  switch (kind) {
    case 1:
      return { columns: 1, rows: 1, featured: false }
    case 2:
      return { columns: 2, rows: 1, featured: false }
    case 4:
      return { columns: 2, rows: 2, featured: false }
    case 8:
      return { columns: 4, rows: 4, featured: true }
    case 16:
      return { columns: 4, rows: 4, featured: false }
  }
}

/** Resize a slot list to fit a layout, keeping existing assignments in order. */
export function fitSlots(slots: (string | null)[], kind: LayoutKind): (string | null)[] {
  const out = slots.slice(0, kind)
  while (out.length < kind) out.push(null)
  return out
}

/** Fill empty slots with cameras that are not already placed. */
export function autoFill(slots: (string | null)[], cameraMacs: string[]): (string | null)[] {
  const used = new Set(slots.filter((s): s is string => s !== null))
  const queue = cameraMacs.filter((m) => !used.has(m))
  return slots.map((s) => (s === null && queue.length > 0 ? queue.shift()! : s))
}

/** Swap two slots (drag-and-drop rearranging). */
export function swapSlots(slots: (string | null)[], from: number, to: number): (string | null)[] {
  if (from === to || from < 0 || to < 0 || from >= slots.length || to >= slots.length) return slots
  const out = slots.slice()
  ;[out[from], out[to]] = [out[to], out[from]]
  return out
}

export function defaultLayout(cameraMacs: string[]): SavedLayout {
  const kind: LayoutKind = cameraMacs.length <= 1 ? 1 : cameraMacs.length <= 2 ? 2 : cameraMacs.length <= 4 ? 4 : cameraMacs.length <= 8 ? 8 : 16
  return { id: 'default', name: 'Default', kind, slots: autoFill(fitSlots([], kind), cameraMacs) }
}
