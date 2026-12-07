import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { DynamoMarket } from './store'

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const now = () => Date.now() / 1000
const market = new DynamoMarket(client, process.env.TABLE_NAME!, now)

// Both triggers use the server clock. Scheduled checks also run when all clients are offline.
export async function handler(event: { source?: string }) {
  const scheduled = event.source === 'aws.events'
  const result = await market.processRisk(now(), scheduled ? 40_000 : 3_000)
  if (result.liquidated || result.pending) console.info('margin risk check', result)
  return result
}
