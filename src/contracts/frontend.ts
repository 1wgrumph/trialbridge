import type { DecisionReceipt, DecisionRequest, Proposal, ProposalRequest, Timeline } from "./actions.ts";
import type { CaseVersion, DemoCase, DemoRequest } from "./case.ts";
import type { AssessmentRequest, AssessmentResult, ScenarioRequest } from "./reasoning.ts";
import type { DiscoveryRequest, DiscoveryResult, ResourcesRequest, ResourcesResult } from "./research.ts";
import type { TravelReplanResult } from "./travel.ts";

export interface JourneyApi {
  openDemo(input: DemoRequest): Promise<CaseVersion>;
  getCase(caseId: string): Promise<DemoCase>;
  resetCase(caseId: string): Promise<void>;
  discover(caseId: string, input: DiscoveryRequest): Promise<DiscoveryResult>;
  assess(caseId: string, input: AssessmentRequest): Promise<AssessmentResult>;
  resources(caseId: string, input: ResourcesRequest): Promise<ResourcesResult>;
  previewScenario(caseId: string, input: ScenarioRequest): Promise<TravelReplanResult>;
  propose(caseId: string, input: ProposalRequest): Promise<Proposal>;
  decide(proposalId: string, input: DecisionRequest): Promise<DecisionReceipt>;
  timeline(caseId: string, cursor?: string): Promise<Timeline>;
}
