import zipCenters from "./zcta.json" with { type: "json" };
import type { PatientProfile } from "../../../ui/types.ts";

export const oncologyConditions: readonly string[] = [
  "Acute Myeloid Leukemia", "Bladder Cancer", "Brain Cancer", "Breast Cancer",
  "Cervical Cancer", "Colon Cancer", "Colorectal Cancer", "Endometrial Cancer",
  "Esophageal Cancer", "Glioblastoma", "Head and Neck Cancer", "Hodgkin Lymphoma",
  "Kidney Cancer", "Leukemia", "Liver Cancer", "Lung Cancer", "Lymphoma", "Melanoma",
  "Multiple Myeloma", "Non-Hodgkin Lymphoma", "Non-Small Cell Lung Cancer",
  "Ovarian Cancer", "Pancreatic Cancer", "Prostate Cancer", "Rectal Cancer", "Sarcoma",
  "Skin Cancer", "Small Cell Lung Cancer", "Stomach Cancer", "Thyroid Cancer",
  "Triple Negative Breast Cancer",
];

const normalize = (value: string) => typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";

export function publicCondition(value: string): string | null {
  const key = normalize(value);
  return oncologyConditions.find(name => normalize(name) === key) ?? null;
}

// Approximate city centers for distance sorting. Never accept street addresses.
const centers: Record<string, [number, number]> = {
  "Atlanta, GA": [33.75,-84.39], "Austin, TX": [30.27,-97.74], "Baltimore, MD": [39.29,-76.61],
  "Boston, MA": [42.36,-71.06], "Chicago, IL": [41.88,-87.63], "Cleveland, OH": [41.5,-81.69],
  "Dallas, TX": [32.78,-96.8], "Denver, CO": [39.74,-104.99], "Detroit, MI": [42.33,-83.05],
  "Houston, TX": [29.76,-95.37], "Kansas City, MO": [39.1,-94.58], "Los Angeles, CA": [34.05,-118.24],
  "Miami, FL": [25.76,-80.19], "Minneapolis, MN": [44.98,-93.27], "Nashville, TN": [36.16,-86.78],
  "New York, NY": [40.71,-74.01], "Philadelphia, PA": [39.95,-75.16], "Phoenix, AZ": [33.45,-112.07],
  "Portland, OR": [45.52,-122.68], "San Antonio, TX": [29.42,-98.49], "San Diego, CA": [32.72,-117.16],
  "San Francisco, CA": [37.77,-122.42], "Seattle, WA": [47.61,-122.33], "Washington, DC": [38.91,-77.04],
};

export const originOptions: readonly string[] = Object.keys(centers);

// 2025 US Census Gazetteer ZIP Code Tabulation Area representative points.
// Keep codes as strings so leading zeroes survive. No network geocoding.
const zipPoints: Readonly<Record<string, readonly number[]>> = zipCenters;
export function isSupportedZip(value: string): boolean {
  return typeof value === "string" && /^[0-9]{5}$/.test(value) && Object.hasOwn(zipPoints, value);
}

export function publicOrigin(value: string) {
  if (isSupportedZip(value)) {
    const [latitude, longitude] = zipPoints[value];
    return { label: value, city: value, state: "", coordinates: {latitude, longitude} };
  }
  const label = originOptions.find(option => normalize(option) === normalize(value));
  if (!label) return null;
  const [city, state] = label.split(", ");
  const [latitude, longitude] = centers[label];
  return {label, city, state, coordinates: {latitude, longitude}};
}

export function newSyntheticProfile(input: {condition:string; ageYears:number; stage?:string; origin:string; radiusMiles?:number}): PatientProfile {
  const condition = publicCondition(input.condition);
  const origin = publicOrigin(input.origin);
  const {ageYears} = input;
  const stage = publicStage(input.stage ?? "");
  if (stage === null || !condition || !origin || !Number.isInteger(ageYears) || ageYears < 1 || ageYears > 120) {
    throw new RangeError("Choose a cancer type and a city or ZIP, then enter an age from 1 to 120.");
  }
  return {
    id: "custom-demo", synthetic: true, ageYears, condition, origin: origin.label, scope: "US",
    stage, biomarkers: {}, priorTreatment: [], currentTherapy: null, medications: [], supplements: null,
    imagingDate: {status:"unknown"}, performanceStatus: null, labResults: null,
    preferences: {diet:"", foodAllergies:null, caregiver:false, accessibleRoomRequested:false, language:"English",
      budgetPerTripCents:0, currency:"USD"},
    visitConfirmed:false,
  };
}

export const stageOptions: readonly string[] = [
  "Stage 0", "Stage I", "Stage II", "Stage III", "Stage IV", "Locally advanced", "Metastatic", "Recurrent",
];
export function publicStage(value:string):string|null {
  if (value === "") return "";
  return stageOptions.find(stage => normalize(stage) === normalize(value)) ?? null;
}

// Suggestions are for the chooser only. Only a confirmed publicCondition can start a search.
function distance(a:string, b:string) {
  let row = Array.from({length:b.length+1}, (_,i) => i);
  for (const char of a) {
    const next = [row[0]+1];
    for (let i=0; i<b.length; i++) {
      next.push(Math.min(row[i]+Number(char !== b[i]), row[i+1]+1, next[i]+1));
    }
    row = next;
  }
  return row[b.length];
}

export function conditionSuggestions(value:string):string[] {
  const cleaned = normalize(value).replace(/[^a-z0-9]+/g," ").trim();
  if (!cleaned) return [...oncologyConditions];
  if (cleaned.length > 100) return [];
  const terms = cleaned.split(" ").filter(word => !["i","was","told","have","it","is","a","the","of","cancer","type","my","in","with","diagnosed"].includes(word));
  const alias: Record<string,string> = {tnbc:"Triple Negative Breast Cancer", nsclc:"Non-Small Cell Lung Cancer", aml:"Acute Myeloid Leukemia"};
  if (terms.length === 1 && Object.hasOwn(alias,terms[0])) return [alias[terms[0]]];
  if (terms.includes("squamous")) {
    const location = terms.filter(term => !["non","squamous","cell","carcinoma"].includes(term));
    if (!location.length) return [];
    return oncologyConditions.filter(label => location.some(term => term.length >= 3 && normalize(label).includes(term)));
  }
  if (!terms.length) return [...oncologyConditions];
  return oncologyConditions.map(label => {
    const words = normalize(label).split(/[ -]/);
    const score = terms.reduce((sum,term) => sum + Math.min(...words.map(word => {
      if (word.startsWith(term)) return 0;
      if (term.length < 4) return Infinity;
      const edits = distance(term,word);
      return edits <= Math.ceil(term.length/5) ? edits : Infinity;
    })),0);
    return {label,score};
  }).filter(item => Number.isFinite(item.score))
    .sort((a,b) => a.score-b.score || a.label.length-b.label.length).map(item => item.label);
}
