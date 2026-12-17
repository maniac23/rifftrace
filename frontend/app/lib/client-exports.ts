import { projectToAlphaTex } from './alphatex'
import { exportFilename } from './exports'
import type { Note, Project } from './schemas'

export interface GuitarPro7ExportResult {
  bytes: Uint8Array
  filename: string
  omittedNotes: Note[]
}

export async function exportGuitarPro7(
  project: Project,
): Promise<GuitarPro7ExportResult> {
  const alphaTab = await import('@coderline/alphatab')
  const projection = projectToAlphaTex(project)
  const settings = new alphaTab.Settings()
  const score = alphaTab.importer.ScoreLoader.loadAlphaTex(projection.tex, settings)
  const bytes = new alphaTab.exporter.Gp7Exporter().export(score, settings)
  return {
    bytes,
    filename: exportFilename(project.title, 'gp7'),
    omittedNotes: projection.omittedNotes,
  }
}
