import { useState } from 'react'
import type { RunSetupReview } from '../scene/runSetupReview'
import type { SetupEditor, SetupTargetSelection } from '../scene/cabinetSetupReview'

export interface RunOption {
  id: string
  label: string
  review: RunSetupReview | null
}

const EDITOR_LABEL: Record<SetupEditor, string> = {
  layout: 'Layout',
  construction: 'Construction',
  fronts: 'Fronts & Drawers',
  interiors: 'Shelves & Interiors',
  materials: 'Materials',
  hardware: 'Hardware',
  worktops: 'Worktops',
  appliances: 'Appliance Bays',
  services: 'Service Openings',
  readiness: 'Manufacturing Readiness',
}

export function RunSetupReviewPanel({
  runs,
  onOpenEditor,
  status,
}: {
  runs: RunOption[]
  onOpenEditor?: (editor: SetupEditor, target?: SetupTargetSelection) => void
  status?: string
}) {
  const [selectedId, setSelectedId] = useState('')
  if (runs.length === 0) {
    return (
      <section aria-label="Run setup review" className="my-4 rounded border p-3">
        <h3 className="font-semibold">Run setup review</h3>
        <p>No cabinet runs are defined in this project.</p>
      </section>
    )
  }
  const selected = runs.find((run) => run.id === selectedId) ?? runs[0]
  const review = selected.review
  const itemNames = new Map(
    review?.itemIds.map((id, index) => [id, review.itemNames[index] ?? id]) ?? [],
  )
  const counts = {
    blocker: review?.findings.filter((finding) => finding.severity === 'blocker').length ?? 0,
    review: review?.findings.filter((finding) => finding.severity === 'review').length ?? 0,
    info: review?.findings.filter((finding) => finding.severity === 'info').length ?? 0,
  }

  return (
    <section aria-label="Run setup review" className="my-4 rounded border p-3">
      <h3 className="font-semibold">Run setup review</h3>
      <label className="block">
        Cabinet run{' '}
        <select
          aria-label="Cabinet run"
          value={selected.id}
          onChange={(event) => setSelectedId(event.target.value)}
        >
          {runs.map((run) => (
            <option key={run.id} value={run.id}>
              {run.label}
            </option>
          ))}
        </select>
      </label>
      {status && (
        <p role="status" className="text-sm">
          {status}
        </p>
      )}
      {review === null ? (
        <p>No readable carcase members in this run.</p>
      ) : (
        <>
          <p className="text-sm">
            {review.impact.itemCount} item{review.impact.itemCount === 1 ? '' : 's'} ·{' '}
            {counts.blocker} blocker · {counts.review} review · {counts.info} info · read-only
          </p>
          {review.warnings.map((warning) => (
            <p role="status" className="text-sm" key={warning}>
              {warning}
            </p>
          ))}
          <details open>
            <summary>Findings ({review.findings.length})</summary>
            {review.findings.length === 0 ? (
              <p>No setup findings for this run.</p>
            ) : (
              <ul>
                {review.findings.map((finding) => (
                  <li key={finding.id} className="my-2 border-t pt-2 text-sm">
                    <p>
                      <strong>{finding.severity}</strong> · {finding.code}: {finding.message}
                    </p>
                    <p>
                      {finding.affectedItemIds.map((id) => itemNames.get(id) ?? id).join(', ')} ·{' '}
                      {finding.occurrences} occurrence{finding.occurrences === 1 ? '' : 's'}
                    </p>
                    {finding.targets.length > 1 && (
                      <p>{finding.targets.length} targets · opens the first</p>
                    )}
                    <button
                      type="button"
                      className="btn-accent"
                      onClick={() => onOpenEditor?.(finding.editor, finding.targets[0]?.selection)}
                    >
                      Open in {EDITOR_LABEL[finding.editor]}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </details>
          <details>
            <summary>Affected outputs</summary>
            <ul className="text-sm">
              <li>{review.impact.cutlistRows.length} cutlist rows</li>
              <li>{review.impact.labels.length} labels</li>
              <li>{review.impact.bomLines.length} BOM lines</li>
              <li>{review.impact.operations.length} operations</li>
              <li>{review.impact.drawings.length} part drawings</li>
            </ul>
          </details>
        </>
      )}
    </section>
  )
}
