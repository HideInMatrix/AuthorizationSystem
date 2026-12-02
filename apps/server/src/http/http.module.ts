import {Module} from '@nestjs/common'
import {FoundationModule} from '../common/foundation.module.js'
import {OidcModule} from '../oidc/oidc.module.js'
import {AccessModule} from '../access/access.module.js'
import {PersonModule} from '../person/person.module.js'
import {OrganizationModule} from '../organization/organization.module.js'
import {AffiliationModule} from '../affiliation/affiliation.module.js'
import {AccountModule} from '../account/account.module.js'
import {HttpAuthorization} from './http-authorization.js'
import {ApplicationController} from './application.controller.js'
import {AdminController} from './admin.controller.js'
import {SelfController} from './self.controller.js'
@Module({imports:[FoundationModule,OidcModule,AccessModule,PersonModule,OrganizationModule,AffiliationModule,AccountModule],providers:[HttpAuthorization],controllers:[ApplicationController,AdminController,SelfController]})
export class HttpModule{}
