import {Module} from '@nestjs/common'
import {FoundationModule} from '#src/common/foundation.module'
import {OidcModule} from '#src/oidc/oidc.module'
import {AccessModule} from '#src/access/access.module'
import {PersonModule} from '#src/person/person.module'
import {OrganizationModule} from '#src/organization/organization.module'
import {AffiliationModule} from '#src/affiliation/affiliation.module'
import {AccountModule} from '#src/account/account.module'
import {HttpAuthorization} from '#src/http/http-authorization'
import {ApplicationController} from '#src/http/application.controller'
import {AdminController} from '#src/http/admin.controller'
import {SelfController} from '#src/http/self.controller'
@Module({imports:[FoundationModule,OidcModule,AccessModule,PersonModule,OrganizationModule,AffiliationModule,AccountModule],providers:[HttpAuthorization],controllers:[ApplicationController,AdminController,SelfController]})
export class HttpModule{}
