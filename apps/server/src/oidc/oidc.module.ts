import {Module} from '@nestjs/common'
import {FoundationModule} from '../common/foundation.module.js'
import {AccountModule} from '../account/account.module.js'
import {AccessModule} from '../access/access.module.js'
import {PersonModule} from '../person/person.module.js'
import {AffiliationModule} from '../affiliation/affiliation.module.js'
import {OidcRegistry} from './registry.service.js'
import {OidcStorage} from './storage.js'
import {OidcRuntime} from './runtime.js'
import {ExternalLoginService} from './external.service.js'
@Module({imports:[FoundationModule,AccountModule,AccessModule,PersonModule,AffiliationModule],providers:[OidcRegistry,OidcStorage,OidcRuntime,ExternalLoginService],exports:[OidcRegistry,OidcStorage,OidcRuntime,ExternalLoginService]})
export class OidcModule{}
