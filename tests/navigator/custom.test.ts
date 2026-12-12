import assert from "node:assert/strict";
import {test} from "node:test";
import {profileSchema} from "../../src/contracts/case.ts";
import {scenarioSchema,quoteSchema} from "../../src/contracts/travel.ts";
import {conditionSuggestions,newSyntheticProfile,publicCondition,publicOrigin,stageOptions} from "../../src/navigator/skills/patient-onboarding/conditions.ts";
import {planningScenario, planningQuotes} from "../../src/navigator/skills/trip-planning/index.ts";

const input = {condition:" melanoma ",ageYears:39,origin:"Seattle, WA"};

test("each custom profile starts with only confirmed clinical facts", () => {
  const profile = profileSchema.parse(newSyntheticProfile(input));
  assert.equal(profile.condition,"Melanoma");
  assert.equal(profile.ageYears,39);
  assert.equal(profile.origin,input.origin);
  assert.equal(profile.stage,"");
  assert.deepEqual(profile.biomarkers,{});
  assert.deepEqual(profile.priorTreatment,[]);
  assert.deepEqual(profile.medications,[]);
  profile.preferences.diet = "sample";
  assert.equal(newSyntheticProfile(input).preferences.diet,"");
  for (const stage of stageOptions) assert.equal(newSyntheticProfile({...input,stage}).stage,stage);
  assert.throws(() => newSyntheticProfile({...input,stage:"unconfirmed notes"}));
});

test("unconfirmed suggestions and private text cannot become public searches", () => {
  assert.equal(conditionSuggestions("melanmoa")[0],"Melanoma");
  assert.equal(conditionSuggestions("I was told I have brest cancer")[0],"Breast Cancer");
  assert.equal(conditionSuggestions("NSCLC")[0],"Non-Small Cell Lung Cancer");
  assert.deepEqual(conditionSuggestions("non-squamous"),[]);
  assert.equal(publicCondition("melanmoa"),null);
  assert.equal(publicCondition("Melanoma and notes"),null);
  assert.equal(publicOrigin("123 Sample Road"),null);
  assert.equal(publicOrigin(input.origin)?.state,"WA");
  for (const ageYears of [0,121,1.5,NaN]) assert.throws(() => newSyntheticProfile({...input,ageYears}));
  assert.throws(() => newSyntheticProfile({...input,origin:""}));
});

test("live trip is hypothetical across year boundary with no sample costs", () => {
  const scenario = scenarioSchema.parse(planningScenario({id:"other"},2,0,false,new Date("2026-12-25T12:00:00Z")));
  assert.equal(scenario.visits[0].date,"2027-01-08");
  assert.equal(scenario.visits[0].confirmed,false);
  assert.deepEqual(scenario.visits[0].requiredAttendees,["patient"]);
  const quote = quoteSchema.parse(planningQuotes(scenario,true)[0]);
  assert.equal(quote.mode,"unavailable");
  assert.ok(quote.lines.every(line => line.unitCents === null));
});

test("local ZIP lookup preserves leading zeros, rejects unknown codes, and never substitutes Austin", () => {
  const origin = publicOrigin("02115");
  assert.equal(origin?.label,"02115");
  assert.equal(origin?.state,"");
  assert.equal(Math.round(origin?.coordinates.latitude ?? 0),42);
  assert.equal(newSyntheticProfile({...input,origin:"02115",radiusMiles:25}).origin,"02115");
  for (const invalid of ["00000","2115","02115-1234","12abc","11223 Sample St","98101 "]) {
    assert.equal(publicOrigin(invalid),null);
  }
});

test("ZIP distance filtering stays local and keeps the origin out of the external query",async () => {
  const {discover} = await import("../../src/research/discovery.ts");
  const origin = publicOrigin("98101");
  assert.ok(origin);
  const result = await discover({condition:"Melanoma",region:"local",radiusMiles:25},{
    origin,
    fetch:async (url) => {
      assert.doesNotMatch(String(url),/98101|Seattle|47\.6|122\.3/);
      return Response.json({studies:[{protocolSection:{
        identificationModule:{nctId:"NCT00000001",briefTitle:"Sample"},
        statusModule:{overallStatus:"RECRUITING"},
        contactsLocationsModule:{locations:[
          {facility:"One",city:"Seattle",state:"Washington",country:"United States",geoPoint:{lat:47.61,lon:-122.33}},
          {facility:"Two",city:"Portland",state:"Oregon",country:"United States",geoPoint:{lat:45.52,lon:-122.68}},
        ]},
      }}]});
    },
  });
  assert.equal(result.status,"ok");
  assert.deepEqual(result.sites.map(s=>s.city),["Seattle"]);
});
