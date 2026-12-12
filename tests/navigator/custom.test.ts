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
