export type FileTreeNode={id:string;parentId:string|null;name:string;kind?:'file'|'folder'}
export type FileTreeEntry<T extends FileTreeNode>={node:T;depth:number;parentId:string|null;hasChildren:boolean;posInSet:number;setSize:number}

export function createFileTreeModel<T extends FileTreeNode>(nodes:readonly T[]){
 const byId=new Map<string,T>()
 for(const node of nodes)if(!byId.has(node.id))byId.set(node.id,node)
 const children=new Map<string|null,T[]>()
 for(const node of byId.values()){
  const parent=node.parentId&&node.parentId!==node.id&&byId.has(node.parentId)?node.parentId:null
  const siblings=children.get(parent)??[]
  siblings.push(node);children.set(parent,siblings)
 }
 return {byId,children}
}
export function flattenFileTree<T extends FileTreeNode>(model:ReturnType<typeof createFileTreeModel<T>>,collapsed:ReadonlySet<string>){
 const entries:FileTreeEntry<T>[]=[],seen=new Set<string>()
 const stack:FileTreeEntry<T>[]=[]
 function push(nodes:T[],depth:number,parentId:string|null){
  for(let i=nodes.length-1;i>=0;i--)stack.push({node:nodes[i],depth,parentId,hasChildren:!!model.children.get(nodes[i].id)?.length,posInSet:i+1,setSize:nodes.length})
 }
 push(model.children.get(null)??[],0,null)
 while(stack.length){
  const entry=stack.pop()!
  if(seen.has(entry.node.id))continue
  seen.add(entry.node.id);entries.push(entry)
  if(!collapsed.has(entry.node.id))push(model.children.get(entry.node.id)??[],entry.depth+1,entry.node.id)
 }
 return entries
}
export function descendantIds<T extends FileTreeNode>(model:ReturnType<typeof createFileTreeModel<T>>,id:string){
 const ids=new Set<string>(),stack=[id]
 while(stack.length){const current=stack.pop()!;if(ids.has(current))continue;ids.add(current);for(const node of model.children.get(current)??[])stack.push(node.id)}
 return ids
}
