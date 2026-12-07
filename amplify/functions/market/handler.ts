import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda'
import { MarketError } from './engine'
import { serve } from './http'
import { DynamoMarket } from './store'

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const lambda = new LambdaClient({maxAttempts: 1})
const riskFunction = process.env.MARGIN_RISK_FUNCTION_NAME
async function checkMarginRisk() {
  const response = await lambda.send(new InvokeCommand({
    FunctionName: riskFunction, InvocationType: 'RequestResponse', Payload: Buffer.from('{}'),
  }))
  if (!response.FunctionError && response.Payload) {
    const status = JSON.parse(Buffer.from(response.Payload).toString())
    if (status.pending === false) return
  }
  throw new MarketError(503, 'market_busy', '信用建玉の清算中です。少し待って注文結果をご確認ください。')
}
const market = new DynamoMarket(client, process.env.TABLE_NAME!, () => Date.now() / 1000,
  riskFunction ? checkMarginRisk : undefined)
export const handler = (event: Parameters<typeof serve>[0]) => serve(event, market, process.env)
