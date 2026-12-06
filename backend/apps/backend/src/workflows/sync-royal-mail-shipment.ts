import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  syncRoyalMailShipmentStep,
  type SyncRoyalMailShipmentStepInput,
} from "./steps/sync-royal-mail-shipment"

export const syncRoyalMailShipmentWorkflow = createWorkflow(
  "sync-royal-mail-shipment",
  function (input: SyncRoyalMailShipmentStepInput) {
    const result = syncRoyalMailShipmentStep(input)
    return new WorkflowResponse(result)
  }
)

export default syncRoyalMailShipmentWorkflow
