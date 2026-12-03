import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import {
  syncCatalogApprovalStep,
  type SyncCatalogApprovalStepInput,
} from "./steps/sync-catalog-approval"

export const syncCatalogApprovalWorkflow = createWorkflow(
  "peptech-sync-catalog-approval",
  function (input: SyncCatalogApprovalStepInput) {
    const result = syncCatalogApprovalStep(input)
    return new WorkflowResponse(result)
  }
)

export default syncCatalogApprovalWorkflow
