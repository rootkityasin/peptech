import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  cancelRoyalMailShipmentStep,
  type CancelRoyalMailShipmentStepInput,
} from "./steps/cancel-royal-mail-shipment"

export const cancelRoyalMailShipmentWorkflow = createWorkflow(
  "cancel-royal-mail-shipment",
  function (input: CancelRoyalMailShipmentStepInput) {
    const result = cancelRoyalMailShipmentStep(input)
    return new WorkflowResponse(result)
  }
)

export default cancelRoyalMailShipmentWorkflow
