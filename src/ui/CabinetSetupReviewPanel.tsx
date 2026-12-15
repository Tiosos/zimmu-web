import type {
  CabinetSetupReview,
  SetupEditor,
  SetupTargetSelection,
} from '../scene/cabinetSetupReview'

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

const SEVERITY_ORDER: Record<CabinetSetupReview['findings'][number]['severity'], number> = {
  blocker: 0,
  review: 1,
  info: 2,
}

export function CabinetSetupReviewPanel({
  review,
  onOpenEditor,
  status,
}: {
  review: CabinetSetupReview | null
  onOpenEditor?: (editor: SetupEditor, target?: SetupTargetSelection) => void
  status?: string
}) {
  if (review === null) {
    return (
      <section aria-label="Cabinet setup review" className="my-4 rounded border p-3">
        <h3 className="font-semibold">Setup review</h3>
        <p>Select a joinery item to review its effective setup.</p>
      </section>
    )
  }
  const findings = [...review.findings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id.localeCompare(b.id),
  )
  return (
    <section aria-label="Cabinet setup review" className="my-4 rounded border p-3">
      <h3 className="font-semibold">Setup review — {review.itemName}</h3>
      <p className="text-sm">
        {review.cabinetIds.length} cabinet{review.cabinetIds.length === 1 ? '' : 's'} · read-only;
        use a finding action to open its editor.
      </p>
      {status && (
        <p role="status" className="text-sm">
          {status}
        </p>
      )}

      <details open>
        <summary>Effective setup</summary>
        {review.effective.length === 0 ? (
          <p>No catalogue-backed values for this item.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th>Setting</th>
                <th>Value</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {review.effective.map((entry) => (
                <tr key={entry.field}>
                  <td>{entry.field}</td>
                  <td>{entry.value}</td>
                  <td>{entry.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>

      <details open>
        <summary>Findings ({findings.length})</summary>
        {findings.length === 0 ? (
          <p>No setup findings for this item.</p>
        ) : (
          <ul>
            {findings.map((finding) => (
              <li key={finding.id} className="my-2 border-t pt-2 text-sm">
                <p>
                  <strong>{finding.severity}</strong> · {finding.code}: {finding.message}
                </p>
                <p>{finding.targets.map((target) => target.label).join(', ')}</p>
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
    </section>
  )
}
