import { ROLE_LABELS } from './api.js'

function initials(user) {
  const names = user.fullName?.trim().split(/\s+/)
  if (names?.length > 1) return names.slice(-2).map(name => name[0]).join('').toUpperCase()
  return (user.fullName || user.username.replace(/^demo_/, '')).slice(0, 2).toUpperCase()
}

export function Avatar({ user }) {
  return <span className="profile-avatar" aria-hidden="true">{initials(user)}</span>
}

export default function AccountIdentity({ user, compact = false }) {
  const role = ROLE_LABELS[user.role]
  const displayName = compact && user.fullName === role ? user.username : user.fullName || user.username
  return <>
    <Avatar user={user} />
    <span className="profile-info">
      {displayName}
      <small>{compact || !user.fullName ? role : user.username + ' · ' + role}</small>
    </span>
  </>
}
