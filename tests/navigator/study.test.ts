import assert from "node:assert/strict";
import {test} from "node:test";
import {discover} from "../../src/research/discovery.ts";
import {discoveryResultSchema} from "../../src/contracts/research.ts";

async function lookup(fields:object) {
  const protocolSection = {
    identificationModule: {nctId:"NCT00000001",briefTitle:"Example study"},
    statusModule: {overallStatus:"RECRUITING"},
    contactsLocationsModule:{locations:[{facility:"Sample site",city:"Denver",state:"Colorado",country:"United States"}]},
    ...fields,
  };
  const response = await discover({region:"us",condition:"Melanoma"}, {
    fetch:async () => Response.json({studies:[{protocolSection}]}),
  });
  const result = discoveryResultSchema.parse(response);
  assert.equal(result.status,"ok");
  assert.equal(result.sites.length,1);
  return result.studies[0];
}

test("study purpose, interventions and published ages survive registry decoding",async () => {
  const study = await lookup({
    descriptionModule:{briefSummary:"Compare two approaches."},
    armsInterventionsModule:{interventions:[{name:"A"},{name:"B"},{name:"A"}]},
    eligibilityModule:{minimumAge:"6 Months",maximumAge:"17 Years",eligibilityCriteria:"See protocol."},
  });
  assert.equal(study.briefSummary,"Compare two approaches.");
  assert.deepEqual(study.interventions,["A","B"]);
  assert.equal(study.minimumAge,"6 Months");
  assert.equal(study.maximumAge,"17 Years");
  assert.equal(study.criteriaText,"See protocol.");
});

test("missing or malformed optional study details leave a usable listing without fabricated facts",async () => {
  const study = await lookup({descriptionModule:{briefSummary:" "},armsInterventionsModule:{interventions:[{},null]},eligibilityModule:{minimumAge:"18 Years"}});
  assert.equal(study.briefSummary,undefined);
  assert.equal(study.interventions?.length ?? 0,0);
  assert.equal(study.minimumAge,"18 Years");
  assert.equal(study.maximumAge,undefined);
  assert.equal(study.criteriaText,"");
});
