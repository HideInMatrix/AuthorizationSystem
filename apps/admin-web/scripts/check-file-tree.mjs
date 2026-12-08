import assert from 'node:assert/strict'
import {createFileTreeModel,flattenFileTree,descendantIds,filterFileTree,inheritedFileTreeIds} from '../src/components/ui/file-tree-model.ts'
const nodes=[
 {id:'a',parentId:null,name:'A'},
 {id:'b',parentId:'a',name:'B'},
 {id:'c',parentId:'a',name:'C'},
 {id:'d',parentId:'b',name:'D'},
 {id:'e',parentId:null,name:'E'},
 {id:'f',parentId:'missing',name:'Scope root'}
]
const model=createFileTreeModel(nodes)
const flat=collapsed=>flattenFileTree(model,new Set(collapsed))
assert.deepEqual(flat([]).map(e=>[e.node.id,e.depth]),[['a',0],['b',1],['d',2],['c',1],['e',0],['f',0]])
assert.deepEqual(flat(['b']).map(e=>e.node.id),['a','b','c','e','f'])
assert.deepEqual(flat(['a']).map(e=>e.node.id),['a','e','f'])
assert.deepEqual([...descendantIds(model,'b')],['b','d'])
assert.equal(flat([]).find(e=>e.node.id==='c').posInSet,2)
assert.equal(flat([]).find(e=>e.node.id==='c').setSize,2)
// Iterative traversal must not overflow the JS stack for deeply nested data.
const deep=Array.from({length:20000},(_,i)=>({id:String(i+1),parentId:i?String(i):null,name:'node'}))
const deepModel=createFileTreeModel(deep)
const deepRows=flattenFileTree(deepModel,new Set())
assert.equal(deepRows.length,20000)
assert.equal(deepRows.at(-1).depth,19999)
assert.equal(descendantIds(deepModel,'1').size,20000)
assert.equal(flattenFileTree(deepModel,new Set(['1'])).length,1)
console.log('PASS: FileTree traversal, scoped roots, collapse, descendant exclusion and 20000 levels')

assert.deepEqual(filterFileTree(model,'D').map(n=>n.id),['a','b','d'])
assert.deepEqual(filterFileTree(model,'missing-search'),[])
assert.deepEqual([...inheritedFileTreeIds(model,new Set(['a']))],['b','d','c'])
assert.equal(inheritedFileTreeIds(deepModel,new Set(['1'])).size,19999)
assert.equal(filterFileTree(deepModel,'node').length,20000)
console.log('PASS: tree search ancestry and inherited selection at 20000 levels')
