import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  createRoyalMailShipmentStep,
  type CreateRoyalMailShipmentStepInput,
} from "./steps/create-royal-mail-shipment"

export const createRoyalMailShipmentWorkflow = createWorkflow(
  "create-royal-mail-shipment",
  function (input: CreateRoyalMailShipmentStepInput) {
    const result = createRoyalMailShipmentStep(input)
    return new WorkflowResponse(result)
  }
)

export default createRoyalMailShipmentWorkflow
