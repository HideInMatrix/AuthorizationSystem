import {Injectable,type NestInterceptor,type ExecutionContext,type CallHandler} from '@nestjs/common'
import {map} from 'rxjs'
import {ResultVO} from './result.vo.js'
import {VOUtils} from '../utils/vo-utils.js'
@Injectable()
export class ResultInterceptor implements NestInterceptor{
  intercept(context:ExecutionContext,next:CallHandler){
    context.switchToHttp().getResponse().statusCode=200
    return next.handle().pipe(map(data=>data instanceof ResultVO?data:VOUtils.success(data)))
  }
}
