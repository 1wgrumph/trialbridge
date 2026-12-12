import type { SkillReplayComparison } from "../skills/propose.ts";

export type Answer<T> = { status: "unknown" } | { status: "known"; value: T };
export interface PatientProfile {
  id: string;
  synthetic: true;
  condition: string;
  stage: string;
  ageYears: number;
  origin: string;
  scope: "US";
  biomarkers: Record<string, string | null>;
  priorTreatment: { agent: string; lastDose: string; line: number | null; reasonStopped: string | null }[];
  medications: { name: string; frequency: string; lastDose: string | null }[];
  currentTherapy: string | null;
  supplements: string[] | null;
  imagingDate: Answer<string>;
  performanceStatus: string | null;
  labResults: Record<string, number> | null;
  preferences: {
    diet: string;
    foodAllergies: string[] | null;
    caregiver: boolean;
    accessibleRoomRequested: boolean;
    language: string;
    budgetPerTripCents: number;
    currency: "USD";
  };
  visitConfirmed: boolean;
}
export type ProviderMode = "live" | "snapshot" | "sandbox" | "simulated" | "unavailable";
export type ProviderKey = "registry" | "tavily" | "claude" | "outreach" | "benefits" | "travel";
export type SiteSortKey = "travel_time" | "estimated_cost" | "distance" | "availability";
export type GeographyScope = "US" | "TX" | "AUSTIN_RADIUS" | "REGIONAL";
export interface SiteCandidate {
  id: string;
  nctId: string;
  facility: string;
  city: string;
  state: string | null;
  localStatus: string | null;
  coordinates: { latitude: number; longitude: number } | null;
  title?: string;
  briefSummary?: string;
  interventions?: string[];
  minimumAge?: string;
  maximumAge?: string;
  phase?: string | null;
  overallStatus?: string;
  lastUpdated?: string | null;
  contacts?: Contact[];
  centralContacts?: Contact[];
  distanceMiles?: number | null;
  travelMinutes?: number | null;
  sourceUrl?: string;
  retrievedAt?: string;
  mode?: ProviderMode;
}
interface Contact {
  name: string | null;
  phone: string | null;
  email: string | null;
}
export interface ClinicalFinding {
  criterionId: string;
  criterionRef?: string;
  factRef: string | null;
  state: "supports" | "possible_conflict" | "unknown" | "needs_review";
  explanation: string;
  question: string | null;
  evidenceIds: string[];
  sourcePassage: string;
  sourceUrl?: string;
  retrievedAt?: string;
  mode?: ProviderMode;
}
export interface SupportResource {
  id?: string;
  category?: string;
  availability?: string;
  priceCents?: number | null;
  travelMinutes?: number | null;
  caregiver?: string;
  accessibility?: string;
  cancellationTerms?: string;
  url: string;
  title: string;
  excerpt: string;
  retrievedAt: string;
  mode: ProviderMode;
  transport?: string;
  stale?: boolean;
  claim?: string;
  restrictions?: string[];
  evidenceIds?: string[];
  siteId?: string;
}
export interface BenefitSummary {
  overallState: string;
  benefitInfo: string[];
  trialQuestions: string[];
  sponsorObligations: string[];
  outstandingAuthorization: string[];
  observedAt?: string;
  source?: string;
  patientShareCents?: number | null;
  denialReason?: string;
}
export interface Visit {
  id: string;
  date: string;
  zone: string;
  source: string;
  confirmed: boolean;
  requiredAttendees: string[];
}
export interface QuoteLine {
  id: string;
  label: string;
  quantity: number;
  unitCents: number | null;
  visitId: string | null;
  basis: "per_visit" | "per_period";
  kind: "cost" | "confirmed_discount" | "later_reimbursement" | "pending_aid";
}
export interface TravelQuote {
  upfrontCents: number;
  partial: boolean;
  budgetFit: "within" | "over" | "undetermined";
  pendingAidCents: number;
  accessibilityVerified: boolean;
  budgetCents?: number;
  budgetPeriod?: string;
  discountCents?: number;
  reimbursementCents?: number;
  lines?: QuoteLine[];
  visits?: Visit[];
  missingItems?: string[];
  remainingConstraints?: string[];
  expiresAt?: string | null;
  cancellationTerms?: string | null;
  mode?: ProviderMode;
  provider?: string;
  options?: { label: string; minutes: number | null; nights: number | null; cents: number | null }[];
}
export interface ScenarioPatchInput {
  moveVisit?: { visitId: string; days: number };
  caregiver?: boolean;
  budgetCents?: number;
}
export interface ScenarioPreview {
  changedFields: string[];
  beforeCents: number;
  afterCents: number;
  affectedVisits: string[];
  missingFacts: string[];
  clinicalReviewRequired: boolean;
  beforePartial?: boolean;
  afterPartial?: boolean;
  staleProposalIds?: string[];
  remainingConstraints?: string[];
  visits?: Visit[];
  budgetCents?: number;
  answer?: string;
  sourceIds?: string[];
}
export type ProposalKind = "coordinator" | "oncologist" | "insurer" | "reservation";
export interface ActionProposal {
  id: string;
  kind: ProposalKind;
  status: string;
  recipient: string;
  disclosures: string[];
  payloadPreview: string;
  digest: string;
  mode: ProviderMode;
  expiry: string;
  attachments?: string[];
  conditions?: string[];
  costCents?: number | null;
  reason?: string;
  caseVersion?: number;
  scenarioVersion?: number;
  reference?: string;
  reply?: string;
  questions?: string[];
}
export interface TimelineEvent {
  id: string;
  at: string;
  kind: string;
  reason: string;
  proposalId?: string | null;
  mode?: ProviderMode;
}
export interface EvidenceReview {
  status: "loading" | "reviewed" | "unavailable";
  supported: string[];
  conflicts: string[];
  questions: string[];
  digest: string;
}
export interface TrialBridgeViewState {
  review?: EvidenceReview;
  caseId: string | null;
  version: number;
  synthetic: true;
  profile: PatientProfile;
  geographyScope: GeographyScope;
  radiusMiles: number;
  sites: SiteCandidate[];
  studyCount: number;
  sitesPartial: boolean;
  nextCursor: string | null;
  selectedSiteId: string | null;
  comparedSiteIds: string[];
  sortBy: SiteSortKey;
  findingsBySite: Record<string, ClinicalFinding[]>;
  supportResourcesBySite: Record<string, SupportResource[]>;
  localResources?: SupportResource[];
  benefitsBySite: Record<string, BenefitSummary>;
  travelBySite: Record<string, TravelQuote>;
  scenarioPreview: ScenarioPreview | null;
  proposals: ActionProposal[];
  timeline: TimelineEvent[];
  providerModes: Record<ProviderKey, ProviderMode>;
  skillReplay: SkillReplayComparison | null;
  activityStage?: "support" | "assessment" | "idle" | "discovering";
  pendingSiteId?: string | null;
  busy?: boolean;
  error?: string | null;
  canUndo?: boolean;
  unresolved?: string[];
}
type Operation = void | Promise<void>;
export type CustomProfileInput = Pick<PatientProfile, "condition" | "ageYears" | "origin"> & {
  stage?: string;
  radiusMiles?: number;
};
export type NavigatorTopic = "trial" | "care" | "travel";
export interface TrialBridgeActions {
  onAskNavigator?(topic: NavigatorTopic): Promise<{ answer: string; sourceUrl?: string }>;
  onOpenCustomProfile?(input: CustomProfileInput): Operation;
  onOpenAustinExample(): Operation;
  onResetDemo(): Operation;
  onUpdateProfile(patch: Partial<PatientProfile>): Operation;
  onChangeScope(scope: GeographyScope, radiusMiles?: number): Operation;
  onLoadMoreSites(): Operation;
  onSelectSite(siteId: string): void;
  onToggleCompareSite(siteId: string): void;
  onChangeSort(sortBy: SiteSortKey): void;
  onPreviewScenario(input: string | ScenarioPatchInput): Operation;
  onSaveScenario(): Operation;
  onUndoScenario(): Operation;
  onCreateProposal(kind: ProposalKind, siteId: string, stayId?: string): Operation;
  onFindLodging?(siteId: string): Operation;
  onReview?(proposalId: string): Operation;
  onDecideProposal(proposalId: string, decision: "approve" | "decline"): Operation;
  onRetryProvider(provider: ProviderKey): Operation;
  onRunSkillReplay(): void;
}
export interface TrialBridgeAppProps {
  state: TrialBridgeViewState;
  actions: TrialBridgeActions;
}
