import {Module,type DynamicModule,type FactoryProvider} from '@nestjs/common'
import {AuthClient,type AuthClientOptions} from './index.js'

export interface AuthModuleAsyncOptions{
  imports?:DynamicModule['imports']
  inject?:FactoryProvider['inject']
  useFactory:(...args:any[])=>AuthClientOptions|Promise<AuthClientOptions>
}
@Module({})
export class AuthModule{
  static register(options:AuthClientOptions):DynamicModule{
    return {module:AuthModule,providers:[{provide:AuthClient,useFactory:()=>new AuthClient(options)}],exports:[AuthClient]}
  }
  static registerAsync(options:AuthModuleAsyncOptions):DynamicModule{
    return {module:AuthModule,imports:options.imports??[],providers:[{provide:AuthClient,inject:options.inject??[],useFactory:async(...args:any[])=>new AuthClient(await options.useFactory(...args))}],exports:[AuthClient]}
  }
}
export {AuthClient}
export type {AuthClientOptions}
