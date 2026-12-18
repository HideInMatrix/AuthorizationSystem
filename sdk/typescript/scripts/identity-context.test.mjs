import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createIdentityMiddleware,identitiesForOrganization,resolveIdentityContext} from '../dist/index.js'

const role=(organizationId,code)=>({organizationId,code,organizationName:'School',name:code})
const profile={sub:'1',identities:[role('2','parent'),role('2','teacher'),role('3','parent')]}
const request=(org,code,method='GET')=>({method,headers:{'X-Organization-Id':org,'x-identity-code':code}})
const all={allowAll:true}

test('single identity default, exact selection, per-school aggregation',()=>{
  const one={...profile,identities:[role('3','parent')]}
  assert.equal(resolveIdentityContext(one,{headers:{}}).identityCode,'parent')
  assert.deepEqual(resolveIdentityContext(profile,request('2','teacher','POST')).identities,[role('2','teacher')])
  assert.deepEqual(resolveIdentityContext(profile,request('2','all'),all).identities,profile.identities.slice(0,2))
  assert.deepEqual(identitiesForOrganization(profile,'3'),[role('3','parent')])
})
test('fail closed on missing, forged, ambiguous and disabled selections',()=>{
  for(const req of [{headers:{}},{headers:{'x-organization-id':'2'}},request('3','teacher'),request('9','all'),
    request('2','all','POST'),request('02','teacher'),request('2','teacher,parent'),request('2',['teacher']),
    {headers:{...request('2','teacher').headers,'X-Identity-Code':'parent'}}]){
    assert.throws(()=>resolveIdentityContext(profile,req,all))
  }
  assert.throws(()=>resolveIdentityContext(profile,request('2','all')))
  for(const identities of [undefined,[],[role('2','all')],[{...role('2','teacher'),enabled:false}]]){
    assert.throws(()=>resolveIdentityContext({sub:'1',identities},request('2','all'),all))
  }
})
test('middleware refreshes UserInfo on every request, clears stale context after revocation',async()=>{
  const req=request('2','teacher')
  let current=profile
  const guard=createIdentityMiddleware({user:{profile:async()=>current}},()=>({sub:'1'}))
  const run=()=>new Promise((resolve,reject)=>guard(req,null,e=>e?reject(e):resolve()))
  await run()
  assert.equal(req.identityContext.sub,'1')
  current={sub:'1',identities:[role('2','parent')]}
  await assert.rejects(run(),e=>e.code===403)
  assert.equal(req.identityContext,undefined)
})
