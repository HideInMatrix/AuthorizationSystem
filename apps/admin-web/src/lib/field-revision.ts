// Same deterministic ordering as the server; field IDs distinguish recreated codes.
export function fieldRevision(fields:readonly {id:string;updatedAt:string}[]){
 return fields.map(f=>f.id+':'+f.updatedAt).sort().join('|')
}
export function grantRevision(grants:readonly {fieldId:string;canRead:boolean;canWrite:boolean}[]){
 return grants.map(g=>g.fieldId+':'+Number(g.canRead)+Number(g.canWrite)).sort().join('|')
}
