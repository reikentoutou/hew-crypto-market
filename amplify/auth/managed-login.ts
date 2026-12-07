import { Aws, Fn, Stack, aws_cognito as cognito } from 'aws-cdk-lib'

export function configureManagedLogin(
  role: 'player' | 'admin',
  poolId: string,
  client: cognito.CfnUserPoolClient,
  origins: string[],
) {
  const stack = Stack.of(client)
  const scopeName = role === 'player' ? 'trade' : 'read'
  const identifier = 'hew-' + role
  const scope = identifier + '/' + scopeName
  const scopes = [{ scopeName, scopeDescription: role === 'player' ? 'Participate in the market' : 'Read operator reports' }]
  if (role === 'admin') scopes.push({ scopeName: 'trade', scopeDescription: 'Trade with the operator treasury' })
  const resourceServer = new cognito.CfnUserPoolResourceServer(stack, role + 'ResourceServer', {
    userPoolId: poolId,
    identifier,
    name: identifier,
    scopes,
  })
  client.allowedOAuthFlowsUserPoolClient = true
  client.allowedOAuthFlows = ['code']
  client.allowedOAuthScopes = ['openid', 'email', ...scopes.map(s => identifier + '/' + s.scopeName)]
  client.callbackUrLs = origins.map(origin => origin + '/auth/' + role + '/callback')
  client.logoutUrLs = origins.map(origin => origin + '/')
  client.supportedIdentityProviders = ['COGNITO']
  client.preventUserExistenceErrors = 'ENABLED'
  // スコープ名は文字列なので、作成順を明示する。
  client.addResourceDependency(resourceServer)

  const stackUuid = Fn.select(2, Fn.split('/', Aws.STACK_ID))
  const domain = new cognito.CfnUserPoolDomain(stack, role + 'Domain', {
    domain: Fn.join('-', [identifier, stackUuid]),
    userPoolId: poolId,
    managedLoginVersion: 2,
  })
  const branding = new cognito.CfnManagedLoginBranding(stack, role + 'Branding', {
    userPoolId: poolId,
    clientId: client.ref,
    useCognitoProvidedValues: true,
  })
  branding.addResourceDependency(domain)

  return {
    scope,
    oidc: {
      issuer: 'https://cognito-idp.' + stack.region + '.' + stack.urlSuffix + '/' + poolId,
      clientId: client.ref,
      domain: 'https://' + domain.ref + '.auth.' + stack.region + '.amazoncognito.com',
    },
  }
}
