import { describe, expect, it } from 'vitest'
import {
  matchShortcut,
  resolveShortcut,
  SHORTCUT_ACTIONS,
  SHORTCUT_DEFINITIONS,
  type ShortcutEventLike,
} from '../../app/lib/shortcuts'

const EMPTY_DOCUMENT = { querySelectorAll: () => [] } as unknown as Document

function event(overrides: Partial<ShortcutEventLike> = {}): ShortcutEventLike {
  return {
    key: ' ',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    defaultPrevented: false,
    target: null,
    ...overrides,
  }
}

describe('shortcut definitions and resolver', () => {
  it('exposes one shared definition list covering every editor shortcut', () => {
    expect(SHORTCUT_DEFINITIONS.map((definition) => definition.action)).toEqual([
      SHORTCUT_ACTIONS.PLAY_PAUSE,
      SHORTCUT_ACTIONS.PREVIOUS_BEAT,
      SHORTCUT_ACTIONS.NEXT_BEAT,
      SHORTCUT_ACTIONS.SKIP_START,
      SHORTCUT_ACTIONS.TOGGLE_LOOP,
      SHORTCUT_ACTIONS.NEXT_FLAGGED_NOTE,
      SHORTCUT_ACTIONS.PREVIOUS_FLAGGED_NOTE,
      SHORTCUT_ACTIONS.UNDO,
      SHORTCUT_ACTIONS.REDO,
    ])
  })

  it('matches Space, beat arrows, Home, loop toggle, and J/K note navigation', () => {
    expect(matchShortcut(event({ key: ' ' }))).toBe(SHORTCUT_ACTIONS.PLAY_PAUSE)
    expect(matchShortcut(event({ key: 'ArrowLeft' }))).toBe(SHORTCUT_ACTIONS.PREVIOUS_BEAT)
    expect(matchShortcut(event({ key: 'ArrowRight' }))).toBe(SHORTCUT_ACTIONS.NEXT_BEAT)
    expect(matchShortcut(event({ key: 'Home' }))).toBe(SHORTCUT_ACTIONS.SKIP_START)
    expect(matchShortcut(event({ key: 'l' }))).toBe(SHORTCUT_ACTIONS.TOGGLE_LOOP)
    expect(matchShortcut(event({ key: 'L' }))).toBe(SHORTCUT_ACTIONS.TOGGLE_LOOP)
    expect(matchShortcut(event({ key: 'j' }))).toBe(SHORTCUT_ACTIONS.NEXT_FLAGGED_NOTE)
    expect(matchShortcut(event({ key: 'K' }))).toBe(SHORTCUT_ACTIONS.PREVIOUS_FLAGGED_NOTE)
    expect(matchShortcut(event({ key: 'Z' }))).toBeNull()
  })

  it('matches Undo and Redo modifier combinations', () => {
    expect(matchShortcut(event({ key: 'z', metaKey: true }))).toBe(SHORTCUT_ACTIONS.UNDO)
    expect(matchShortcut(event({ key: 'Z', ctrlKey: true }))).toBe(SHORTCUT_ACTIONS.UNDO)
    expect(matchShortcut(event({ key: 'z', metaKey: true, shiftKey: true }))).toBe(
      SHORTCUT_ACTIONS.REDO,
    )
    expect(matchShortcut(event({ key: 'Z', ctrlKey: true, shiftKey: true }))).toBe(
      SHORTCUT_ACTIONS.REDO,
    )
    expect(matchShortcut(event({ key: 'y', ctrlKey: true }))).toBe(SHORTCUT_ACTIONS.REDO)
    expect(matchShortcut(event({ key: 'y', metaKey: true }))).toBeNull()
    expect(matchShortcut(event({ key: 'z', ctrlKey: true, altKey: true }))).toBeNull()
  })

  it('ignores modifier combinations, composition, and already-handled events', () => {
    expect(matchShortcut(event({ key: ' ', metaKey: true }))).toBeNull()
    expect(matchShortcut(event({ key: 'l', ctrlKey: true }))).toBeNull()
    expect(matchShortcut(event({ key: 'l', altKey: true }))).toBeNull()
    expect(resolveShortcut(event({ key: ' ', defaultPrevented: true }), EMPTY_DOCUMENT)).toBeNull()
    expect(
      resolveShortcut(event({ key: ' ', isComposing: true }), EMPTY_DOCUMENT),
    ).toBeNull()
    expect(
      resolveShortcut(event({ key: 'z', metaKey: true, defaultPrevented: true }), EMPTY_DOCUMENT),
    ).toBeNull()
  })

  it('suppresses shortcuts while an overlay is open', () => {
    const openOverlayDocument = {
      querySelectorAll: () => [
        { getClientRects: () => [{ width: 100, height: 100 }] },
      ],
    } as unknown as Document
    expect(resolveShortcut(event({ key: 'j' }), openOverlayDocument)).toBeNull()
    expect(resolveShortcut(event({ key: ' ' }), EMPTY_DOCUMENT)).toBe(
      SHORTCUT_ACTIONS.PLAY_PAUSE,
    )
  })
})
