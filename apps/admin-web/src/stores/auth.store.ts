import {create} from 'zustand'
import {persist,createJSONStorage} from 'zustand/middleware'
import type {StateStore,User} from 'oidc-client-ts'

type AuthState={
  records:Record<string,string>
  user:User|null
  ready:boolean
  error:string
  forceLogin:boolean
}
export const useAuthStore=create<AuthState>()(persist(
  ():AuthState=>({records:{},user:null,ready:false,error:'',forceLogin:false}),
  {
    name:'authsys-admin-session',
    storage:createJSONStorage(()=>window.sessionStorage),
    // Only the protocol's serialized records persist. Runtime state and
    // administrator authorization are reconstructed and checked on each boot.
    partialize:state=>({records:state.records}),
  },
))

/** OIDC remains responsible for serialization, PKCE and token lifecycle.
 * Both its stores use one Zustand persistence backend, never a second token copy. */
export function protocolStore(kind:'state'|'user'):StateStore{
  const prefix=kind+':'
  const storageKey=(key:string)=>prefix+key
  const legacyKey=(key:string)=>'oidc.'+key
  // Strip obsolete refresh credentials even from pre-rollback persisted users.
  const sanitize=(value:string)=>{
    if(kind!=='user')return value
    const record=JSON.parse(value)
    if(!Object.hasOwn(record,'refresh_token'))return value
    delete record.refresh_token
    return JSON.stringify(record)
  }
  const write=(key:string,value:string)=>useAuthStore.setState(s=>({records:{...s.records,[storageKey(key)]:sanitize(value)}}))
  return {
    async set(key,value){
      write(key,value)
      window.sessionStorage.removeItem(legacyKey(key))
    },
    async get(key){
      const records=useAuthStore.getState().records
      if(Object.hasOwn(records,storageKey(key))){
        const stored=records[storageKey(key)]!,value=sanitize(stored)
        if(value!==stored)write(key,value)
        return value
      }
      // One-time lazy migration of existing browser sessions and pending callbacks.
      const previous=window.sessionStorage.getItem(legacyKey(key))
      if(previous!==null){write(key,previous);window.sessionStorage.removeItem(legacyKey(key))}
      return previous===null?null:sanitize(previous)
    },
    async remove(key){
      const value=await this.get(key)
      useAuthStore.setState(s=>{
        const records={...s.records};delete records[storageKey(key)];return {records}
      })
      window.sessionStorage.removeItem(legacyKey(key))
      return value
    },
    async getAllKeys(){
      const keys=Object.keys(useAuthStore.getState().records).filter(k=>k.startsWith(prefix)).map(k=>k.slice(prefix.length))
      // Old WebStorageStateStore used the same oidc. prefix for state/user.
      const legacy=Object.keys(window.sessionStorage).filter(k=>k.startsWith('oidc.')&&(kind==='user'?k.startsWith('oidc.user:'):!k.startsWith('oidc.user:'))).map(k=>k.slice(5))
      return [...new Set([...keys,...legacy])]
    },
  }
}
