import { lineErrors } from './issueFormat.js'

export default function IssueError({ error }) {
  if (!error) return null
  const details = Object.entries(lineErrors(error))
  return <div role="alert" className="error-banner">
    {error.message}
    {details.length > 0 && <ul>{details.map(([sku, text]) => <li key={sku}><b>{sku}</b> · {text}</li>)}</ul>}
  </div>
}
