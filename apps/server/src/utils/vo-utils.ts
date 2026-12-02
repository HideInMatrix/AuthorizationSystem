import {ResultVO} from '../vo/result.vo.js'
export class VOUtils{
  static success<T>(data?:T):ResultVO<T>{
    return new ResultVO(0,'接口调用成功',data??null)
  }
  static error(code:number,msg:string):ResultVO<never>{
    return new ResultVO<never>(code,msg,null)
  }
}
