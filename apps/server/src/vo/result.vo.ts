/** Unified client-facing business response. Domain services remain independent of HTTP. */
export class ResultVO<T>{
  constructor(
    public readonly code:number,
    public readonly msg:string,
    public readonly data:T|null,
  ){}
}
