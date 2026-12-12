import type { Quote, Scenario } from "../../../contracts/travel.ts";

export function planningScenario(site: {id:string}, version:number, budgetCents:number, caregiver:boolean, now = new Date()): Scenario {
  const day = (offset: number) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0,10);
  return {
    id: "scenario-" + site.id, version, parentVersion: version, patch: null,
    budget: {startDate: day(0), endDate: day(29), amountCents:budgetCents, currency:"USD"},
    visits:[{
      id:"visit-" + site.id, siteId:site.id, date: day(14), zone:"Local time to be confirmed",
      source:"Example date two weeks from today. Check with the study team.", confirmed:false,
      requiredAttendees: caregiver ? ["patient","caregiver"] : ["patient"],
    }],
  };
}

export function planningQuotes(scenario: Scenario, accessible:boolean): Quote[] {
  return scenario.visits.map(visit => ({
    provider:"No confirmed prices", mode:"unavailable", visitId:visit.id,
    lines:["Travel","Lodging","Meals","Parking"].map(label => ({
      id:visit.id + "-" + label.toLowerCase(), label, visitId:visit.id,
      basis:"per_visit", kind:"cost", quantity:1, unitCents:null,
    })),
    cancellationTerms:null, expiresAt:null, assistanceStatus:"unknown",
    missingItems:accessible ? ["Accessible room verification"] : [],
  }));
}
