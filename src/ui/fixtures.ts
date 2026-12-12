import type { TrialBridgeViewState } from "./types";

// Rehearsal only. Do not substitute these records for unavailable provider responses.
export function createAustinDemoViewState(): TrialBridgeViewState {
  return {
    caseId:"sample",version:1,synthetic:true,
    profile:{
      id:"austin-demo-01",synthetic:true,ageYears:52,origin:"Austin, TX",scope:"US",
      condition:"Triple Negative Breast Cancer",stage:"metastatic",
      biomarkers:{ER:"negative",PR:"negative",HER2:"negative","PD-L1":null,BRCA:null},
      priorTreatment:[{agent:"paclitaxel",lastDose:"2026-10-09",line:null,reasonStopped:null}],
      currentTherapy:null,medications:[{name:"loratadine",frequency:"as needed",lastDose:null}],
      supplements:null,imagingDate:{status:"unknown"},performanceStatus:null,labResults:null,
      preferences:{diet:"vegetarian",foodAllergies:null,caregiver:true,accessibleRoomRequested:true,language:"English",budgetPerTripCents:60000,currency:"USD"},
      visitConfirmed:false,
    },
    geographyScope:"US",radiusMiles:50,sites:[
      {id:"sample-a",nctId:"NCT00000001",facility:"Sample Cancer Institute",city:"Austin",state:"TX",coordinates:{latitude:30.27,longitude:-97.74},localStatus:"RECRUITING",overallStatus:"RECRUITING",phase:"Phase 2",distanceMiles:9,travelMinutes:20,retrievedAt:"2026-12-12T16:00:00Z"},
      {id:"sample-b",nctId:"NCT00000001",facility:"Sample Research Center",city:"Houston",state:"TX",coordinates:{latitude:29.76,longitude:-95.37},localStatus:null,overallStatus:"RECRUITING",phase:"Phase 2",distanceMiles:165,travelMinutes:172,retrievedAt:"2026-12-12T16:00:00Z"},
      {id:"sample-c",nctId:"NCT00000002",facility:"Sample Oncology Center",city:"Boston",state:"MA",coordinates:{latitude:42.36,longitude:-71.06},localStatus:"RECRUITING",phase:"Phase 1",distanceMiles:1965,travelMinutes:310,retrievedAt:"2026-12-12T16:00:00Z"},
    ],studyCount:2,sitesPartial:false,nextCursor:null,selectedSiteId:null,comparedSiteIds:[],sortBy:"distance",
    findingsBySite:{},supportResourcesBySite:{},benefitsBySite:{},travelBySite:{},
    scenarioPreview:null,proposals:[],timeline:[],providerModes:{registry:"snapshot",tavily:"snapshot",claude:"snapshot",outreach:"simulated",benefits:"simulated",travel:"simulated"},skillReplay:null,
  };
}
