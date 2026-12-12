import {test} from "node:test";
import assert from "node:assert/strict";
import {extractIntake} from "../../src/navigator/skills/patient-onboarding/conversation.ts";

test("the next answer fills only the missing age",()=>{
  const first = extractIntake("My dad has lung cancer. Is there a trial near Denver?");
  assert.deepEqual(first,{condition:"Lung Cancer",origin:"Denver, CO"});
  assert.deepEqual(extractIntake("62",first),{...first,ageYears:62});
  assert.deepEqual(extractIntake("fifty eight",first),{...first,ageYears:58});
});
test("a complete request captures confirmed choices without unrelated text",()=>{
  const result = extractIntake("I'm 39 and have stage 3 melanoma near 98101 within 25 miles. Email private@example.org.");
  assert.deepEqual(result,{ageYears:39,condition:"Melanoma",stage:"Stage III",origin:"98101",radiusMiles:25});
  const changed = extractIntake("Anywhere in the US",result);
  assert.equal(changed.radiusMiles,undefined);
  assert.equal(changed.condition,"Melanoma");
});
test("ambiguous language and competing diagnoses need confirmation",()=>{
  for (const text of ["non-squamous","lung cancer or breast cancer","they ruled out melanoma","I don't have melanoma"]) {
    assert.equal(extractIntake(text).condition,undefined);
  }
  assert.equal(extractIntake("non small cell lung cancer").condition,"Non-Small Cell Lung Cancer");
  assert.equal(extractIntake("I have brest cancer").suggestions?.[0],"Breast Cancer");
  assert.equal(extractIntake("melanoma, not sure of the stage").condition,"Melanoma");
});
test("age, ZIP, stage and distance cannot silently substitute for each other",()=>{
  assert.equal(extractIntake("I am 50 miles away").ageYears,undefined);
  assert.equal(extractIntake("02501").ageYears,undefined);
  assert.equal(extractIntake("stage 4").ageYears,undefined);
  assert.equal(extractIntake("stage 3B").stage,undefined);
  assert.equal(extractIntake("00000",{origin:"Seattle, WA"}).origin,undefined);
  assert.equal(extractIntake("not stage 4",{condition:"Melanoma"}).condition,"Melanoma");
});
