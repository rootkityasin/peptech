import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  despatchRoyalMailShipmentStep,
  type DespatchRoyalMailShipmentStepInput,
} from "./steps/despatch-royal-mail-shipment"

export const despatchRoyalMailShipmentWorkflow = createWorkflow(
  "despatch-royal-mail-shipment",
  function (input: DespatchRoyalMailShipmentStepInput) {
    const result = despatchRoyalMailShipmentStep(input)
    return new WorkflowResponse(result)
  }
)

export default despatchRoyalMailShipmentWorkflow
