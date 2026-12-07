import { defineBackend } from '@aws-amplify/backend'
import { marshall } from '@aws-sdk/util-dynamodb'
import { AwsCustomResource, AwsCustomResourcePolicy, PhysicalResourceId } from 'aws-cdk-lib/custom-resources'
import {
  Duration, RemovalPolicy, Stack,
  aws_apigatewayv2 as gateway,
  aws_apigatewayv2_authorizers as authorizers,
  aws_apigatewayv2_integrations as integrations,
  aws_cognito as cognito, aws_dynamodb as dynamodb, aws_iam as iam,
  aws_events as events, aws_events_targets as targets,
} from 'aws-cdk-lib'
import { auth } from './auth/resource'
import { configureManagedLogin } from './auth/managed-login'
import { adminMarket, playerMarket, publicMarket, marginRisk } from './functions/market/resource'
import { openingTreasury, operatorId } from './functions/market/treasury'
import { ACCOUNTS_PK, MARKET_HEAD_SK, newHead } from './functions/market/engine'

const backend = defineBackend({ auth, publicMarket, playerMarket, adminMarket, marginRisk })
const player = backend.auth.resources
const authStack = Stack.of(player.userPool)
const serviceStack = Stack.of(backend.publicMarket.resources.lambda)
const isSandbox = backend.stack.node.tryGetContext('amplify-backend-type') === 'sandbox'
const localOrigin = 'http://localhost:5173'
const origins = isSandbox ? [localOrigin] : []
const configuredOrigin = process.env.HEW_FRONTEND_ORIGIN
if (configuredOrigin) {
  const url = new URL(configuredOrigin)
  if ((url.protocol !== 'https:' && !(isSandbox && url.origin === localOrigin))
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('HEW_FRONTEND_ORIGIN must identify the frontend HTTPS origin.')
  }
  if (!origins.includes(url.origin)) origins.push(url.origin)
}
if (origins.length === 0) throw new Error('Set HEW_FRONTEND_ORIGIN for the Hosting branch.')

player.cfnResources.cfnIdentityPool.allowUnauthenticatedIdentities = false
player.cfnResources.cfnUserPool.userPoolTier = 'ESSENTIALS'
const playerLogin = configureManagedLogin('player', player.userPool.userPoolId, player.cfnResources.cfnUserPoolClient, origins)
const removalPolicy = isSandbox ? RemovalPolicy.DESTROY : RemovalPolicy.RETAIN
if (!isSandbox) {
  player.cfnResources.cfnUserPool.deletionProtection = 'ACTIVE'
  player.userPool.applyRemovalPolicy(removalPolicy)
}

const adminPool = new cognito.UserPool(authStack, 'OperatorPool', {
  selfSignUpEnabled: false,
  signInAliases: { email: true },
  signInCaseSensitive: false,
  autoVerify: { email: true },
  standardAttributes: { email: { required: true, mutable: true } },
  mfa: cognito.Mfa.REQUIRED,
  mfaSecondFactor: { otp: true, sms: false },
  accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
  featurePlan: cognito.FeaturePlan.ESSENTIALS,
  deletionProtection: !isSandbox,
  removalPolicy,
})
new cognito.CfnUserPoolGroup(authStack, 'Operators', { userPoolId: adminPool.userPoolId, groupName: 'operators' })
const adminClient = new cognito.CfnUserPoolClient(authStack, 'OperatorClient', {
  userPoolId: adminPool.userPoolId,
  generateSecret: false,
  enableTokenRevocation: true,
  accessTokenValidity: 15,
  idTokenValidity: 15,
  tokenValidityUnits: { accessToken: 'minutes', idToken: 'minutes' },
})
const adminLogin = configureManagedLogin('admin', adminPool.userPoolId, adminClient, origins)

// 関数、API、テーブルを同じスタックに置き、認証スタックを一方向に参照する。
const table = new dynamodb.Table(serviceStack, 'MarketTable', {
  partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
  sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
  billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: !isSandbox },
  deletionProtection: !isSandbox,
  removalPolicy,
})
const environment = {
  TABLE_NAME: table.tableName,
  PLAYER_POOL_ID: player.userPool.userPoolId,
  PLAYER_CLIENT_ID: playerLogin.oidc.clientId,
  ADMIN_POOL_ID: adminPool.userPoolId,
  ADMIN_CLIENT_ID: adminLogin.oidc.clientId,
}
for (const fn of [backend.publicMarket, backend.playerMarket, backend.adminMarket]) {
  for (const [name, value] of Object.entries(environment)) fn.addEnvironment(name, value)
}

const publicLambda = backend.publicMarket.resources.lambda
const playerLambda = backend.playerMarket.resources.lambda
const adminLambda = backend.adminMarket.resources.lambda
const riskLambda = backend.marginRisk.resources.lambda
backend.marginRisk.addEnvironment('TABLE_NAME', table.tableName)
for (const trading of [backend.playerMarket, backend.adminMarket]) {
  trading.addEnvironment('MARGIN_RISK_FUNCTION_NAME', riskLambda.functionName)
  riskLambda.grantInvoke(trading.resources.lambda)
}
new events.Rule(serviceStack, 'ExhibitionMarginCheck', {
  schedule: events.Schedule.rate(Duration.minutes(1)),
  targets: [new targets.LambdaFunction(riskLambda, {retryAttempts: 2, maxEventAge: Duration.minutes(5)})],
})
function tableAccess(actions: string[], partitions: string[]) {
  return new iam.PolicyStatement({
    actions: actions.map(action => 'dynamodb:' + action),
    resources: [table.tableArn],
    conditions: { 'ForAllValues:StringLike': { 'dynamodb:LeadingKeys': partitions } },
  })
}
// 新規環境にだけ初値を投入する。再試行、更新、削除で約定済みの相場を上書きしない。
const openingTime = Number(process.env.HEW_MARKET_OPENED_AT ?? Math.floor(Date.now() / 1000))
if (!Number.isSafeInteger(openingTime) || openingTime <= 0) {
  throw new Error('HEW_MARKET_OPENED_AT must be a positive Unix timestamp in seconds.')
}
// 以前の発行分の約定・口座・分足を残し、新しい発行分だけを初期化する。
const closesAt = process.env.HEW_MARKET_CLOSES_AT ? Number(process.env.HEW_MARKET_CLOSES_AT) : undefined
if (closesAt !== undefined && (!Number.isSafeInteger(closesAt) || closesAt <= 0)) {
  throw new Error('HEW_MARKET_CLOSES_AT must be a Unix timestamp in seconds.')
}
const seed = (item: object, id: string) => ({
  service: 'DynamoDB', action: 'putItem',
  parameters: {
    TableName: table.tableName, Item: marshall(item, { removeUndefinedValues: true }),
    ConditionExpression: 'attribute_not_exists(pk)',
  },
  ignoreErrorCodesMatching: '^ConditionalCheckFailedException$',
  physicalResourceId: PhysicalResourceId.of(id),
})
// Only the configured end is updatable. Re-deploying never resets trading state or the clock.
new AwsCustomResource(serviceStack, 'OpenHistoricalShareIssue', {
  onCreate: seed(newHead(openingTime, closesAt), 'historical-share-issue-3'),
  ...(closesAt === undefined ? {} : { onUpdate: {
    service: 'DynamoDB', action: 'updateItem',
    parameters: {
      TableName: table.tableName, Key: marshall({pk: 'MARKET', sk: MARKET_HEAD_SK}),
      UpdateExpression: 'SET closesAt = :end ADD #v :one',
      ConditionExpression: 'attribute_exists(pk) AND opened < :end AND (closesAt = :end OR (attribute_not_exists(closesAt) AND #last < :end AND :now < :end))',
      ExpressionAttributeValues: marshall({':end': closesAt, ':one': 1, ':now': Math.floor(Date.now() / 1000)}),
      ExpressionAttributeNames: {'#v': 'version', '#last': 'last'},
    },
    physicalResourceId: PhysicalResourceId.of('historical-share-issue-3'),
  }}),
  installLatestAwsSdk: false,
  policy: AwsCustomResourcePolicy.fromStatements([tableAccess(['PutItem', 'UpdateItem'], ['MARKET'])]),
})
new AwsCustomResource(serviceStack, 'OpenHistoricalTreasury', {
  onCreate: seed(openingTreasury(openingTime), 'historical-treasury-3'),
  installLatestAwsSdk: false,
  policy: AwsCustomResourcePolicy.fromStatements([tableAccess(['PutItem'], [ACCOUNTS_PK])]),
})
const publicPartitions = ['MARKET', ACCOUNTS_PK, 'SERIES#ISSUE3#*']
const marginMembers = 'MARGIN#ISSUE3'
riskLambda.addToRolePolicy(tableAccess(['GetItem', 'Query', 'PutItem'], [...publicPartitions, 'PLAYER#ISSUE3#*', marginMembers]))
riskLambda.addToRolePolicy(tableAccess(['DeleteItem'], [marginMembers]))
playerLambda.addToRolePolicy(tableAccess(['GetItem', 'Query', 'PutItem', 'DeleteItem'], [marginMembers]))
publicLambda.addToRolePolicy(tableAccess(['GetItem', 'Query'], publicPartitions))
playerLambda.addToRolePolicy(tableAccess(['GetItem', 'Query', 'PutItem'], [...publicPartitions, 'PLAYER#ISSUE3#*']))
adminLambda.addToRolePolicy(tableAccess(['GetItem', 'Query', 'PutItem'], [...publicPartitions, 'STAFF', 'PLAYER#ISSUE3#' + operatorId]))
adminLambda.addToRolePolicy(new iam.PolicyStatement({
  actions: ['cognito-idp:AdminGetUser', 'cognito-idp:AdminGetUserAuthFactors'],
  resources: [adminPool.userPoolArn],
}))

const api = new gateway.HttpApi(serviceStack, 'MarketApi', {
  corsPreflight: {
    allowOrigins: origins,
    allowMethods: [gateway.CorsHttpMethod.GET, gateway.CorsHttpMethod.PUT, gateway.CorsHttpMethod.POST],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: Duration.hours(1),
  },
})
const publicRoutes = new integrations.HttpLambdaIntegration('PublicRoutes', publicLambda)
const playerRoutes = new integrations.HttpLambdaIntegration('PlayerRoutes', playerLambda)
const adminRoutes = new integrations.HttpLambdaIntegration('AdminRoutes', adminLambda)
const playerAccess = new authorizers.HttpJwtAuthorizer('PlayerAccess', playerLogin.oidc.issuer, {
  jwtAudience: [playerLogin.oidc.clientId],
})
const adminAccess = new authorizers.HttpJwtAuthorizer('AdminAccess', adminLogin.oidc.issuer, {
  jwtAudience: [adminLogin.oidc.clientId],
})
for (const path of ['/market', '/market/{symbol}/candles', '/ranking']) {
  api.addRoutes({ path, methods: [gateway.HttpMethod.GET], integration: publicRoutes })
}
for (const [method, path] of [
  [gateway.HttpMethod.PUT, '/me/profile'], [gateway.HttpMethod.GET, '/me/portfolio'],
  [gateway.HttpMethod.POST, '/margin/quotes'], [gateway.HttpMethod.POST, '/margin/trades'],
  [gateway.HttpMethod.POST, '/quotes'], [gateway.HttpMethod.POST, '/trades'],
] as const) {
  api.addRoutes({
    path, methods: [method], integration: playerRoutes, authorizer: playerAccess,
    authorizationScopes: [playerLogin.scope],
  })
}
for (const path of ['/admin/market', '/admin/ranking.csv', '/admin/portfolio']) {
  api.addRoutes({
    path, methods: [gateway.HttpMethod.GET], integration: adminRoutes, authorizer: adminAccess,
    authorizationScopes: [adminLogin.scope],
  })
}
for (const path of ['/admin/quotes', '/admin/trades']) {
  api.addRoutes({
    path, methods: [gateway.HttpMethod.POST], integration: adminRoutes,
    authorizer: adminAccess, authorizationScopes: ['hew-admin/trade'],
  })
}
backend.addOutput({ custom: { apiUrl: api.apiEndpoint, playerAuth: playerLogin.oidc, adminAuth: adminLogin.oidc } })
