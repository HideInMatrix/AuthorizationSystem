export type Organization={id:string;parentId:string|null;name:string;createdAt:string;updatedAt:string}
export type Field={id:string;code:string;name:string;type:string;enabled:boolean;required:boolean;uniqueEnabled:boolean;options?:{code:string;name:string}[]|null;sort:number}
export type Person={personId:string;name:string|null;mobile:string|null;idCard:string|null;status:string;extraFields:Record<string,unknown>;createdAt:string;updatedAt:string}
export type IdentityType={id:string;code:string;name:string;enabled:boolean}
export type RelationType={id:string;code:string;forwardName:string;reverseName:string;enabled:boolean}
export type Identity={identityTypeId:string;code:string;name:string;organizationId:string;organizationName:string;enabled:boolean}
export type Relation={relationId:string;relationTypeId:string;relationName:string;relatedPersonId:string;direction:'out'|'in';enabled:boolean}
export type Account={personId:string;username:string|null;hasPassword:boolean;status:string;createdAt:string}
export type Session={id:string;createdAt:string|null;expiresAt:string;clients:string[]}
export type LoginBinding={id:string;provider:string;namespace:string;createdAt:string}
export type App={id:string;name:string;url:string|null;status:string;registrationPolicy:'closed'|'open';accessPolicy:'authorized'|'authenticated';authConfig:{returnIdentities:boolean;workbenchLoginUri?:string}}
export type AppDetail=App&{oidc:null|{clientId:string;mode:'public'|'confidential';redirectUris:string[];hasSecret:boolean};externalProviders:AuthProvider[];workbench:null|{loginUri:string;entryUrl:string};grants:{operations:string[];fields:{fieldId:string;canRead:boolean;canWrite:boolean}[];organizations:string[];persons:{personId:string;decision:string}[]}}
export type Administrator={personId:string;kind:'super'|'normal';enabled?:boolean;capabilities:string[];organizationIds?:string[]}
export type Me=Administrator&{operations:string[];availableCapabilities:string[];organizationIds:string[]}
export type Audit={id:string;appId:string|null;actorAccountId:string|null;action:string;resourceType:string;resourceId:string|null;occurredAt:string;result:string;detail:Record<string,unknown>}

export type AuthProvider={id:string;name:string;kind:'wechat_web'|'wechat_mini'|'wecom_web';appId:string;agentId:string|null;enabled:boolean;applicationIds?:string[]}
