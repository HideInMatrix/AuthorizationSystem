import type {DatabaseService} from '#src/prisma/database.module'
import {PersonVault,readStoredProfiles,decodeProfile} from '#src/person/person-vault'
import {normalize,UniqueKeys,type FieldRule} from '#src/person/person-fields'

/** Offline maintenance performed before listening; old registrations must match
 * the decrypted original values exactly before any index is replaced. */
export async function rotateUniqueIndex(db:DatabaseService,vault:PersonVault,current:UniqueKeys,previous=process.env.PERSON_UNIQUE_PREVIOUS_KEYS??''){
  const keys=new Map<string,UniqueKeys>([[current.prefix,current]])
  for(const value of previous.split(',').filter(Boolean)){const key=new UniqueKeys(value);keys.set(key.prefix,key)}
  return db.client.transaction(async tx=>{
    await tx.query(tx.raw.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(81012,2)`.returnsRow({locked:'pg/int4@1'}).build())
    const rules:FieldRule[]=(await tx.orm.public.PersonField.all()).filter(f=>f.enabled&&f.uniqueEnabled)
    const stored=await tx.orm.public.PersonUniqueValue.all()
    if(!rules.length&&!stored.length)return 0
    const existing=new Map(stored.map(r=>[r.fieldId+':'+r.personId,r.valueKey]))
    const next:{fieldId:bigint;personId:bigint;valueKey:string}[]=[]
    const seen=new Set<string>()
    let changes=0
    const allRules=await tx.orm.public.PersonField.all()
    for(let page=1;;page++){
      const batch=await readStoredProfiles(tx,page,200)
      if(!batch.length)break
      for(const {row,extras} of batch){
      const values=decodeProfile(row,extras,allRules,vault)
      for(const rule of rules){
        const value=normalize(rule,values[rule.code]??null)
        const index=rule.id+':'+row.id
        if(value===null){if(existing.has(index))throw new Error('UNIQUE_REGISTRY_INCONSISTENT');continue}
        const old=existing.get(index)
        if(!old)throw new Error('UNIQUE_REGISTRY_INCONSISTENT')
        const oldKey=keys.get(old.slice(0,33))
        if(!oldKey||oldKey.value(rule,value)!==old)throw new Error('UNIQUE_KEY_MISMATCH')
        const valueKey=current.value(rule,value),unique=rule.id+':'+valueKey
        if(seen.has(unique))throw new Error('UNIQUE_REGISTRY_INCONSISTENT')
        seen.add(unique)
        existing.delete(index)
        if(old!==valueKey)changes++
        next.push({fieldId:rule.id,personId:row.id,valueKey})
      }
    }
    }
    if(existing.size)throw new Error('UNIQUE_REGISTRY_INCONSISTENT')
    if(changes){
      await tx.execute(tx.raw.sql`DELETE FROM public.person_unique_value WHERE true`.affectedCount().build())
      for(const row of next)await tx.orm.public.PersonUniqueValue.create(row)
    }
    return changes
  })
}
