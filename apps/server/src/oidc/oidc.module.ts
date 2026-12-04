import {Module} from '@nestjs/common'
import {FoundationModule} from '#src/common/foundation.module'
import {AccountModule} from '#src/account/account.module'
import {AccessModule} from '#src/access/access.module'
import {PersonModule} from '#src/person/person.module'
import {AffiliationModule} from '#src/affiliation/affiliation.module'
import {OidcRegistry} from '#src/oidc/registry.service'
import {OidcStorage} from '#src/oidc/storage'
import {OidcRuntime} from '#src/oidc/runtime'
import {ExternalLoginService} from '#src/oidc/external.service'
@Module({imports:[FoundationModule,AccountModule,AccessModule,PersonModule,AffiliationModule],providers:[OidcRegistry,OidcStorage,OidcRuntime,ExternalLoginService],exports:[OidcRegistry,OidcStorage,OidcRuntime,ExternalLoginService]})
export class OidcModule{}
