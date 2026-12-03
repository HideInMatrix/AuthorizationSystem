/** Canonical email login identifier. Email is not proof of mailbox ownership. */
export function normalizeEmail(value:unknown):string|null {
  if(typeof value!=='string')return null
  const email=value.trim().toLowerCase()
  if(email.length>254)return null
  const parts=email.split('@')
  if(parts.length!==2)return null
  const [local,domain]=parts
  if(!local||local.length>64||! /^[a-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)||local.startsWith('.')||local.endsWith('.')||local.includes('..'))return null
  if(!domain||!domain.includes('.')||!domain.split('.').every(label=>label.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)))return null
  return email
}
export function normalizeLogin(value:unknown):string|null {
  return normalizeEmail(value)??normalizePhone(value)??(typeof value==='string'&&/^[a-zA-Z0-9_.-]{3,64}$/.test(value)?value.toLowerCase():null)
}

// A verified international phone number is a login alias, not a person ID.
export function normalizePhone(value:unknown):string|null {
  return typeof value==='string'&&/^\+[1-9][0-9]{6,14}$/.test(value.trim())?value.trim():null
}
