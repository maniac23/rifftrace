import {
  GP_LEGACY_ENCODINGS,
  type GuitarProEncoding,
  type ParsedGuitarPro,
} from '~/lib/guitar-pro-import'
import {
  practiceGuitarProDraftSchema,
  practiceGuitarProPreviewSchema,
  practicePreviewResponseSchema,
  type PracticeGuitarProPreview,
  type PracticePreviewResponse,
} from '~/lib/practice-schemas'

const DATABASE_NAME = 'rifftrace-import-draft'
const DATABASE_VERSION = 1
const STORE_NAME = 'importDraft'
const METADATA_KEY = 'metadata'
const FILES_KEY = 'files'
const DRAFT_VERSION = 1
const DEFAULT_GP_ENCODING: GuitarProEncoding = 'windows-1252'
const DEFAULT_FILE_NAME = 'file'
const DEFAULT_FILE_TYPE = ''
const DEFAULT_LAST_MODIFIED = 0

export interface ImportDraftMetadata {
  name: string
  tuningId: string
  activeTrackId: string
  excludedNoteIds: string[]
  preview: PracticePreviewResponse | null
  gpDraft: ParsedGuitarPro | null
  gpPreview: PracticeGuitarProPreview | null
  gpEncoding: GuitarProEncoding
  isConfirmed: boolean
  isNameValidationActive: boolean
}

export interface ImportDraftFiles {
  audioFile: File | null
  tabFile: File | null
}

export interface StoredImportDraft {
  metadata: ImportDraftMetadata
  files: ImportDraftFiles
}

interface StoredFileRecord {
  blob: Blob
  name: string
  type: string
  lastModified: number
}

interface StoredFilesRecord {
  audioFile: StoredFileRecord | null
  tabFile: StoredFileRecord | null
}

let databasePromise: Promise<IDBDatabase | null> | null = null
let writeChain: Promise<void> = Promise.resolve()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isGuitarProEncoding(value: unknown): value is GuitarProEncoding {
  return (
    typeof value === 'string'
    && GP_LEGACY_ENCODINGS.includes(value as GuitarProEncoding)
  )
}

function openImportDraftDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null)
  }
  if (databasePromise) return databasePromise
  databasePromise = new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      databasePromise = null
      resolve(null)
    }
    request.onblocked = () => {
      databasePromise = null
      resolve(null)
    }
  })
  return databasePromise
}

function readStoredValue(database: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(STORE_NAME, 'readonly')
      const request = transaction.objectStore(STORE_NAME).get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(undefined)
      transaction.onabort = () => resolve(undefined)
    } catch {
      resolve(undefined)
    }
  })
}

function writeStoredValue(
  database: IDBDatabase,
  key: string,
  value: unknown,
): Promise<void> {
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      transaction.objectStore(STORE_NAME).put(value, key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => resolve()
      transaction.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

function deleteStoredValues(database: IDBDatabase, keys: readonly string[]): Promise<void> {
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      for (const key of keys) store.delete(key)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => resolve()
      transaction.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
}

function enqueueDatabaseWrite(operation: () => Promise<void>): Promise<void> {
  writeChain = writeChain.then(operation, operation)
  return writeChain
}

function serializeDraftFile(file: File | null): StoredFileRecord | null {
  if (!file) return null
  return {
    blob: file,
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
  }
}

function parseStoredFile(value: unknown): File | null {
  if (!isRecord(value) || !(value.blob instanceof Blob)) return null
  const name = typeof value.name === 'string' ? value.name : DEFAULT_FILE_NAME
  const type = typeof value.type === 'string' ? value.type : DEFAULT_FILE_TYPE
  const lastModified = typeof value.lastModified === 'number'
    ? value.lastModified
    : DEFAULT_LAST_MODIFIED
  return new File([value.blob], name, { type, lastModified })
}

function parseStoredFiles(value: unknown): ImportDraftFiles {
  if (!isRecord(value)) return { audioFile: null, tabFile: null }
  return {
    audioFile: parseStoredFile(value.audioFile),
    tabFile: parseStoredFile(value.tabFile),
  }
}

function parsePreview(value: unknown): PracticePreviewResponse | null {
  if (value === null) return null
  const parsed = practicePreviewResponseSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

function parseGuitarProPreview(value: unknown): PracticeGuitarProPreview | null {
  if (value === null) return null
  const parsed = practiceGuitarProPreviewSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

function parseGuitarProDraft(value: unknown): ParsedGuitarPro | null {
  if (!isRecord(value)) return null
  const draft = practiceGuitarProDraftSchema.safeParse(value.draft)
  if (!draft.success || !isGuitarProEncoding(value.encoding) || typeof value.sourceSha256 !== 'string') {
    return null
  }
  return {
    draft: draft.data,
    encoding: value.encoding,
    sourceFormat: draft.data.sourceFormat,
    sourceSha256: value.sourceSha256,
  }
}

function parseStoredMetadata(raw: unknown): ImportDraftMetadata | null {
  if (typeof raw !== 'string') return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed) || parsed.version !== DRAFT_VERSION) return null
  if (
    typeof parsed.name !== 'string'
    || typeof parsed.tuningId !== 'string'
    || typeof parsed.activeTrackId !== 'string'
    || !Array.isArray(parsed.excludedNoteIds)
    || !parsed.excludedNoteIds.every((noteId) => typeof noteId === 'string')
  ) {
    return null
  }
  return {
    name: parsed.name,
    tuningId: parsed.tuningId,
    activeTrackId: parsed.activeTrackId,
    excludedNoteIds: parsed.excludedNoteIds,
    preview: parsePreview(parsed.preview),
    gpDraft: parseGuitarProDraft(parsed.gpDraft),
    gpPreview: parseGuitarProPreview(parsed.gpPreview),
    gpEncoding: isGuitarProEncoding(parsed.gpEncoding)
      ? parsed.gpEncoding
      : DEFAULT_GP_ENCODING,
    isConfirmed: typeof parsed.isConfirmed === 'boolean' ? parsed.isConfirmed : false,
    isNameValidationActive: typeof parsed.isNameValidationActive === 'boolean'
      ? parsed.isNameValidationActive
      : false,
  }
}

export async function loadImportDraft(): Promise<StoredImportDraft | null> {
  const database = await openImportDraftDatabase()
  if (!database) return null
  const [storedMetadata, storedFiles] = await Promise.all([
    readStoredValue(database, METADATA_KEY),
    readStoredValue(database, FILES_KEY),
  ])
  const metadata = parseStoredMetadata(storedMetadata)
  if (!metadata) return null
  return { metadata, files: parseStoredFiles(storedFiles) }
}

export function saveImportDraftMetadata(metadata: ImportDraftMetadata): Promise<void> {
  const serialized = JSON.stringify({ version: DRAFT_VERSION, ...metadata })
  return enqueueDatabaseWrite(async () => {
    const database = await openImportDraftDatabase()
    if (!database) return
    await writeStoredValue(database, METADATA_KEY, serialized)
  })
}

export function saveImportDraftFiles(files: ImportDraftFiles): Promise<void> {
  const serialized: StoredFilesRecord = {
    audioFile: serializeDraftFile(files.audioFile),
    tabFile: serializeDraftFile(files.tabFile),
  }
  return enqueueDatabaseWrite(async () => {
    const database = await openImportDraftDatabase()
    if (!database) return
    await writeStoredValue(database, FILES_KEY, serialized)
  })
}

export function clearImportDraft(): Promise<void> {
  return enqueueDatabaseWrite(async () => {
    const database = await openImportDraftDatabase()
    if (!database) return
    await deleteStoredValues(database, [METADATA_KEY, FILES_KEY])
  })
}
