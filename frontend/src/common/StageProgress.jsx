/** The stages of a chain: done, current, or still to come. `at` is the stage the case is at (or, when `stopped`,
 * the stage where a rejection ended it); `labels` maps a stage to its name. */
export default function StageProgress({ stages, labels, at, stopped = false }) {
  const index = stages.indexOf(at)
  return (
    <ol className="stage-progress" aria-label="Approval stages">
      {stages.map((stage, i) => {
        const state = i < index ? 'done' : i === index ? (stopped ? 'stopped' : 'current') : 'todo'
        const note = { done: 'done', current: 'current stage', stopped: 'not approved here', todo: '' }[state]
        return (
          <li key={stage} className={`stage-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            {labels[stage]}{note && <span className="field-hint"> ({note})</span>}
          </li>
        )
      })}
    </ol>
  )
}
