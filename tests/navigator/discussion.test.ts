import {test} from "node:test";
import assert from "node:assert/strict";
import {discussionQuestion} from "../../src/navigator/skills/patient-onboarding/discussion.ts";

test("the patient question contrasts the reported stage with terms in this title only",()=>{
  const profile = {stage:"Stage III",condition:"Melanoma"};
  const question = discussionQuestion(profile,"Study for previously treated unresectable or metastatic melanoma");
  assert.match(question,/Stage III melanoma/);
  assert.match(question,/previously treated/);
  assert.match(question,/unresectable/);
  assert.match(question,/metastatic/);
  assert.doesNotMatch(question,/eligible|qualify/i);
  assert.doesNotMatch(discussionQuestion(profile,"Another study"),/metastatic/);
  assert.doesNotMatch(discussionQuestion({...profile,stage:"private notes"}),/private notes/);
});
