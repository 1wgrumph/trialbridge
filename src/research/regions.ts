const states = new Map([
  ["al", "alabama"], ["ak", "alaska"], ["az", "arizona"], ["ar", "arkansas"],
  ["ca", "california"], ["co", "colorado"], ["ct", "connecticut"], ["de", "delaware"],
  ["dc", "district of columbia"], ["fl", "florida"], ["ga", "georgia"], ["hi", "hawaii"],
  ["id", "idaho"], ["il", "illinois"], ["in", "indiana"], ["ia", "iowa"],
  ["ks", "kansas"], ["ky", "kentucky"], ["la", "louisiana"], ["me", "maine"],
  ["md", "maryland"], ["ma", "massachusetts"], ["mi", "michigan"], ["mn", "minnesota"],
  ["ms", "mississippi"], ["mo", "missouri"], ["mt", "montana"], ["ne", "nebraska"],
  ["nv", "nevada"], ["nh", "new hampshire"], ["nj", "new jersey"], ["nm", "new mexico"],
  ["ny", "new york"], ["nc", "north carolina"], ["nd", "north dakota"], ["oh", "ohio"],
  ["ok", "oklahoma"], ["or", "oregon"], ["pa", "pennsylvania"], ["ri", "rhode island"],
  ["sc", "south carolina"], ["sd", "south dakota"], ["tn", "tennessee"], ["tx", "texas"],
  ["ut", "utah"], ["vt", "vermont"], ["va", "virginia"], ["wa", "washington"],
  ["wv", "west virginia"], ["wi", "wisconsin"], ["wy", "wyoming"],
  ["as", "american samoa"], ["gu", "guam"], ["mp", "northern mariana islands"],
  ["pr", "puerto rico"], ["vi", "u.s. virgin islands"],
]);
const postalCodes = new Map([...states].map(([code, state]) => [state, code]));

export const normalized = (value: string | null | undefined) =>
  (value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export function stateName(value: string | null | undefined): string {
  const text = normalized(value);
  return states.get(text) ?? text;
}

export function stateCode(value: string | null | undefined): string | undefined {
  return postalCodes.get(stateName(value));
}
