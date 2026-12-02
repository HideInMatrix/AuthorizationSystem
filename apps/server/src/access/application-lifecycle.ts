/** Internal tombstone in existing JSON contract; never accepted as public configuration. */
export function isDeletedApplication(row:{authConfig:unknown}|null|undefined){
  const config=row?.authConfig
  return !!config&&typeof config==='object'&&Object.hasOwn(config,'deletedAt')
}
