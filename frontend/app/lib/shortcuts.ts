export const SHORTCUT_ACTIONS = {
  PLAY_PAUSE: 'play-pause',
  PREVIOUS_BEAT: 'previous-beat',
  NEXT_BEAT: 'next-beat',
  SKIP_START: 'skip-start',
  TOGGLE_LOOP: 'toggle-loop',
  NEXT_FLAGGED_NOTE: 'next-flagged-note',
  PREVIOUS_FLAGGED_NOTE: 'previous-flagged-note',
  UNDO: 'undo',
  REDO: 'redo',
} as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[keyof typeof SHORTCUT_ACTIONS]

export interface ShortcutDefinition {
  action: ShortcutAction
  keys: readonly string[]
  label: string
  hasFlaggedNotesRequirement?: boolean
}

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  { action: SHORTCUT_ACTIONS.PLAY_PAUSE, keys: ['Space'], label: 'Play or pause' },
  { action: SHORTCUT_ACTIONS.PREVIOUS_BEAT, keys: ['←'], label: 'Previous beat' },
  { action: SHORTCUT_ACTIONS.NEXT_BEAT, keys: ['→'], label: 'Next beat' },
  { action: SHORTCUT_ACTIONS.SKIP_START, keys: ['Home'], label: 'Skip to start' },
  { action: SHORTCUT_ACTIONS.TOGGLE_LOOP, keys: ['L'], label: 'Enable or disable loop' },
  {
    action: SHORTCUT_ACTIONS.NEXT_FLAGGED_NOTE,
    keys: ['J'],
    label: 'Next flagged note',
    hasFlaggedNotesRequirement: true,
  },
  {
    action: SHORTCUT_ACTIONS.PREVIOUS_FLAGGED_NOTE,
    keys: ['K'],
    label: 'Previous flagged note',
    hasFlaggedNotesRequirement: true,
  },
  { action: SHORTCUT_ACTIONS.UNDO, keys: ['Cmd/Ctrl+Z'], label: 'Undo' },
  {
    action: SHORTCUT_ACTIONS.REDO,
    keys: ['Shift+Cmd/Ctrl+Z', 'Ctrl+Y'],
    label: 'Redo',
  },
] as const

export interface ShortcutEventLike {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey?: boolean
  defaultPrevented: boolean
  isComposing?: boolean
  target?: EventTarget | null
}

const EDITABLE_TARGET_SELECTOR = [
  'input',
  'textarea',
  'select',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="spinbutton"]',
  '[role="listbox"]',
  '[role="menu"]',
].join(', ')

const NATIVE_SPACE_TARGET_SELECTOR = [
  'button',
  'a[href]',
  'summary',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
].join(', ')

const BLOCKING_OVERLAY_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
].join(', ')

function closestElement(target: EventTarget | null, selector: string): Element | null {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return null
  return target.closest(selector)
}

export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  return closestElement(target, EDITABLE_TARGET_SELECTOR) !== null
}

export function isNativeSpaceShortcutTarget(target: EventTarget | null): boolean {
  return closestElement(target, NATIVE_SPACE_TARGET_SELECTOR) !== null
}

export function hasOpenShortcutOverlay(root: Document = document): boolean {
  for (const element of root.querySelectorAll(BLOCKING_OVERLAY_SELECTOR)) {
    if (element.getClientRects().length > 0) return true
  }
  return false
}

export function matchShortcut(event: ShortcutEventLike): ShortcutAction | null {
  const key = event.key
  const normalized = key.length === 1 ? key.toLowerCase() : key
  if (event.metaKey || event.ctrlKey) {
    if (event.altKey) return null
    if (normalized === 'z') {
      return event.shiftKey ? SHORTCUT_ACTIONS.REDO : SHORTCUT_ACTIONS.UNDO
    }
    if (normalized === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) {
      return SHORTCUT_ACTIONS.REDO
    }
    return null
  }
  if (event.altKey) return null
  if (key === ' ' || key === 'Spacebar') return SHORTCUT_ACTIONS.PLAY_PAUSE
  if (key === 'ArrowLeft') return SHORTCUT_ACTIONS.PREVIOUS_BEAT
  if (key === 'ArrowRight') return SHORTCUT_ACTIONS.NEXT_BEAT
  if (key === 'Home') return SHORTCUT_ACTIONS.SKIP_START
  if (normalized === 'l') return SHORTCUT_ACTIONS.TOGGLE_LOOP
  if (normalized === 'j') return SHORTCUT_ACTIONS.NEXT_FLAGGED_NOTE
  if (normalized === 'k') return SHORTCUT_ACTIONS.PREVIOUS_FLAGGED_NOTE
  return null
}

export function resolveShortcut(
  event: ShortcutEventLike,
  root: Document = document,
): ShortcutAction | null {
  if (event.defaultPrevented || event.isComposing) return null
  if (isEditableShortcutTarget(event.target ?? null)) return null
  if (hasOpenShortcutOverlay(root)) return null
  const action = matchShortcut(event)
  if (action === SHORTCUT_ACTIONS.PLAY_PAUSE && isNativeSpaceShortcutTarget(event.target ?? null)) {
    return null
  }
  return action
}
