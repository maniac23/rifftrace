export interface ShortcutItem {
  keys: string[]
  label: string
  requiresFlagged?: boolean
}

export interface ShortcutGroup {
  title: string
  items: ShortcutItem[]
}

/** Single source of truth for the keyboard help popover and behaviour checks. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Transport',
    items: [
      { keys: ['Space'], label: 'Play or pause (not while typing)' },
      { keys: ['←', '→'], label: 'Move the playhead one beat' },
      { keys: ['Home'], label: 'Jump to the start' },
      { keys: ['L'], label: 'Toggle loop' },
    ],
  },
  {
    title: 'Focused controls',
    items: [
      { keys: ['←', '→'], label: 'Waveform slider: seek half a second' },
      { keys: ['←', '→'], label: 'Focused slider: adjust its value natively' },
      { keys: ['Space'], label: 'Button, switch, or link: activate it' },
    ],
  },
  {
    title: 'Review & editing',
    items: [
      { keys: ['J'], label: 'Next flagged note', requiresFlagged: true },
      { keys: ['K'], label: 'Previous flagged note', requiresFlagged: true },
      { keys: ['Ctrl', 'Z'], label: 'Undo last edit (⌘Z on macOS)' },
      { keys: ['Ctrl', 'Shift', 'Z'], label: 'Redo edit (⇧⌘Z on macOS)' },
      { keys: ['Esc'], label: 'Close Inspector drawer or dialog' },
    ],
  },
]
