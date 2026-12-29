// Brewing maths. Everything is metric internally: litres, kilograms, grams, °C, EBC.

export const L_PER_GAL = 3.785411784;
export const LB_PER_KG = 2.20462262;

export const DEFAULT_EQUIP = {
  batchSize: 21,     // litres into the fermenter
  efficiency: 72,    // brewhouse efficiency, %
  boilTime: 60,      // minutes
  boilOff: 3.5,      // litres per hour
  kettleLoss: 1.5,   // litres left behind as trub
  absorption: 1.0,   // litres of water held per kg of grain
  mashLoss: 0,       // litres left in the mash tun (dead space)
  mashRatio: 3.0,    // litres of water per kg of grain
  grainTemp: 18,     // °C
};

const num = (v, d = 0) => {
  const x = parseFloat(v);
  return Number.isFinite(x) ? x : d;
};

export const isMashed = f => (f.type || 'grain') === 'grain';

// ---- unit conversions -------------------------------------------------
export const ebcToSrm = e => e / 1.97;
export const srmToEbc = s => s * 1.97;
export const lovibondToSrm = l => Math.max(0, 1.3546 * l - 0.76);
export const srmToLovibond = s => (s + 0.76) / 1.3546;
export const cToF = c => c * 9 / 5 + 32;
export const sgToPlato = sg => -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg ** 3;
export const platoToSg = p => 1 + p / (258.6 - (p / 258.2) * 227.1);
export const yieldToPotential = pct => 1 + (pct / 100) * 0.04621;
export const potentialToYield = sg => ((sg - 1) / 0.04621) * 100;

const SRM_HEX = ['#FFF4B8', '#FFE699', '#FFD878', '#FFCA5A', '#FFBF42', '#FBB123', '#F8A600', '#F39C00', '#EA8F00',
  '#E58500', '#DE7C00', '#D77200', '#CF6900', '#CB6200', '#C35900', '#BB5100', '#B54C00', '#B04500', '#A63E00',
  '#A13700', '#9B3200', '#952D00', '#8E2900', '#882300', '#821E00', '#7B1A00', '#771900', '#701400', '#6A0E00',
  '#660D00', '#5E0B00', '#5A0A02', '#600903', '#520907', '#4C0505', '#470606', '#440607', '#3F0708', '#3B0607',
  '#3A070B', '#36080A'];
export const srmToHex = srm => SRM_HEX[Math.max(0, Math.min(40, Math.round(num(srm))))];

// ---- core formulas ----------------------------------------------------
export const abv = (og, fg) => (og - fg) * 131.25;

// Tinseth utilisation for `minutes` of boiling at wort gravity `sg`.
export const tinseth = (minutes, sg) =>
  1.65 * Math.pow(0.000125, sg - 1) * (1 - Math.exp(-0.04 * minutes)) / 4.15;

// Isomerisation rate below boiling, relative to 100 °C (Malowicki & Shellhammer).
export const isoRate = tempC => Math.exp(-9773 / (tempC + 273.15)) / Math.exp(-9773 / 373.15);

export function hopIbu(hop, { boilTime, boilSG, postBoilVol }) {
  const grams = num(hop.amount), alpha = num(hop.alpha);
  if (!grams || !alpha || !postBoilVol) return 0;
  let minutes = 0, factor = 1;
  switch (hop.use || 'boil') {
    case 'boil': minutes = num(hop.time); break;
    case 'first wort': minutes = boilTime; factor = 1.1; break;
    case 'whirlpool': minutes = num(hop.time) * isoRate(num(hop.temp, 80)); break;
    case 'mash': minutes = boilTime; factor = 0.2; break;
    default: return 0; // dry hop
  }
  if ((hop.form || 'pellet') === 'pellet') factor *= 1.1;
  const mgPerL = (alpha / 100) * grams * 1000 / postBoilVol;
  return tinseth(minutes, boilSG) * mgPerL * factor;
}

// Everything the recipe editor shows, from one recipe and one equipment profile.
// The order of a recipe's lists. Hops: the first one to go in is on top (mash, first wort, boil from
// the longest time, hop stand from the hottest and then the longest, dry hop from the most days).
// Fermentables: the heaviest is on top. Rows that are equal keep their order.
const HOP_USES = ['mash', 'first wort', 'boil', 'whirlpool', 'dry hop'];
const useRank = h => { const i = HOP_USES.indexOf(h.use || 'boil'); return i < 0 ? 2 : i; };
export const hopOrder = (a, b) => useRank(a) - useRank(b)
  || (useRank(a) === 3 ? num(b.temp, 80) - num(a.temp, 80) : 0)
  || (useRank(a) < 2 ? 0 : num(b.time) - num(a.time));
export const fermentableOrder = (a, b) => num(b.amount) - num(a.amount);
// Sorts both lists of a recipe in place. Returns true when a row moved.
export function sortIngredients(r) {
  let moved = false;
  for (const [k, order] of [['hops', hopOrder], ['fermentables', fermentableOrder]]) {
    if (!Array.isArray(r?.[k])) continue;
    const was = [...r[k]];
    r[k].sort(order);
    moved ||= r[k].some((x, i) => x !== was[i]);
  }
  return moved;
}

export function recipeStats(r, equip = {}) {
  const eq = { ...DEFAULT_EQUIP, ...equip };
  const batch = num(r.batchSize, eq.batchSize);
  const boilTime = num(r.boilTime, eq.boilTime);
  const eff = num(r.efficiency, eq.efficiency) / 100;
  const gal = batch / L_PER_GAL;
  const ferms = r.fermentables || [];

  let mashPts = 0, sugarPts = 0, mcu = 0, grainKg = 0, totalKg = 0;
  for (const f of ferms) {
    const kg = num(f.amount), lb = kg * LB_PER_KG;
    const ppg = (num(f.potential, 1.037) - 1) * 1000;
    if (isMashed(f)) { mashPts += lb * ppg; grainKg += kg; } else sugarPts += lb * ppg;
    mcu += lb * ebcToSrm(num(f.color)); // malt °L taken as equal to SRM, as most brewing software does
    totalKg += kg;
  }
  const points = gal > 0 ? (mashPts * eff + sugarPts) / gal : 0;
  const og = 1 + points / 1000;

  const yeasts = (r.yeasts || []).filter(y => num(y.attenuation) > 0);
  const attenuation = yeasts.length ? yeasts.reduce((a, y) => a + num(y.attenuation), 0) / yeasts.length : 75;
  const fg = 1 + (points * (1 - attenuation / 100)) / 1000;

  const postBoilVol = batch + num(eq.kettleLoss);

  // Morey, over all the wort at the end of the boil (the colour is in what stays in the kettle too).
  const colourGal = postBoilVol / L_PER_GAL;
  const srm = colourGal > 0 && mcu > 0 ? 1.4922 * Math.pow(mcu / colourGal, 0.6859) : 0;
  const preBoilVol = postBoilVol + num(eq.boilOff) * boilTime / 60;
  const preBoilSG = 1 + (points * postBoilVol / preBoilVol) / 1000;
  const boilSG = (preBoilSG + og) / 2;

  const hopIbus = (r.hops || []).map(h => hopIbu(h, { boilTime, boilSG, postBoilVol }));
  const ibu = hopIbus.reduce((a, b) => a + b, 0);

  const ratio = num(r.mashRatio, eq.mashRatio);
  const mashWater = grainKg * ratio;
  const spargeWater = grainKg > 0 ? Math.max(0, preBoilVol + num(eq.mashLoss) - (mashWater - grainKg * num(eq.absorption))) : 0;
  const mashTemp = num(r.mash?.[0]?.temp, 66);
  const strikeTemp = ratio > 0 ? (0.41 / ratio) * (mashTemp - num(eq.grainTemp)) + mashTemp : mashTemp;

  return {
    og, fg, abv: abv(og, fg), ibu, srm, ebc: srmToEbc(srm), buGu: points > 0 ? ibu / points : 0,
    attenuation, grainKg, totalKg, mashPts, sugarPts,
    fermPct: ferms.map(f => (totalKg > 0 ? num(f.amount) / totalKg * 100 : 0)),
    hopIbus, postBoilVol, preBoilVol, preBoilSG,
    mashWater, spargeWater, totalWater: grainKg > 0 ? mashWater + spargeWater : preBoilVol, strikeTemp,
  };
}

// Brewhouse efficiency actually achieved, from a measured OG and volume into the fermenter.
export function measuredEfficiency(r, og, volumeL, equip = {}) {
  const s = recipeStats(r, equip);
  if (!s.mashPts || !og || !volumeL) return null;
  const pts = (og - 1) * 1000 * (volumeL / L_PER_GAL);
  return (pts - s.sugarPts) / s.mashPts * 100;
}

// What the brews on one equipment profile say about its numbers. `brews` is [{ id, data }]. For each
// number: the middle value of the last five brews that measured it (so one odd brew or typing slip
// does not move it), the brews behind it, and whether it is far enough from the profile to act on.
//   efficiency  from the OG and the litres into the fermenter
//   boilOff     litres an hour, from pre-boil volume less what reached the fermenter. The kettle loss
//               of the profile is taken as right, because a log does not hold the volume after the boil
export const LEARN = {
  efficiency: { min: 3, last: 5, digits: 0, step: 2, of: (b, eq) => {
    const v = measuredEfficiency(b.recipe, num(b.measured?.og), num(b.measured?.fermenterVol), eq);
    return v >= 30 && v <= 100 ? v : null;
  } },
  boilOff: { min: 3, last: 5, digits: 1, step: 0.3, of: (b, eq) => {
    const pre = num(b.measured?.preBoilVol), into = num(b.measured?.fermenterVol), hours = num(b.recipe?.boilTime, eq.boilTime) / 60;
    if (!pre || !into || !hours) return null;
    const v = (pre - into - num(eq.kettleLoss)) / hours;
    return v > 0 && v * hours < pre * 0.4 ? v : null;
  } },
};
export function learnEquipment(brews, profile) {
  const eq = { ...DEFAULT_EQUIP, ...profile };
  const newest = [...brews].sort((a, b) => (b.data.brewDate || '').localeCompare(a.data.brewDate || ''));
  return Object.fromEntries(Object.entries(LEARN).map(([k, { min, last, digits, step, of }]) => {
    const used = [];
    for (const { id, data } of newest) {
      const value = data.recipe ? of(data, eq) : null;
      if (value != null) used.push({ id, name: data.name, value });
      if (used.length === last) break;
    }
    const v = used.map(x => x.value).sort((a, b) => a - b), mid = v.length >> 1;
    const value = v.length < min ? null : +(v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2).toFixed(digits);
    return [k, { now: num(profile[k], DEFAULT_EQUIP[k]), value, used, min, change: value != null && Math.abs(value - num(profile[k], DEFAULT_EQUIP[k])) >= step - 1e-9 }];
  }));
}

// ---- standalone tools -------------------------------------------------
const hydroPoly = f => 1.00130346 - 0.000134722124 * f + 0.00000204052596 * f * f - 0.00000000232820948 * f ** 3;
export const hydrometerCorrect = (sg, tempC, calC = 20) => sg * hydroPoly(cToF(tempC)) / hydroPoly(cToF(calC));

// Refractometer with alcohol present (Terrill cubic). Brix readings are divided by the wort correction factor.
export function refractometerFG(originalBrix, currentBrix, wcf = 1.04) {
  const i = originalBrix / wcf, f = currentBrix / wcf;
  return 1 - 0.0044993 * i + 0.011774 * f + 0.00027581 * i * i - 0.0012717 * f * f - 0.00000728 * i ** 3 + 0.000063293 * f ** 3;
}

// CO2 already dissolved in beer that finished fermenting at tempC, in volumes.
export const residualCO2 = tempC => {
  const f = cToF(tempC);
  return 3.0378 - 0.050062 * f + 0.00026555 * f * f;
};

// Grams of priming sugar for `litres` of beer.
export function primingSugar(litres, tempC, targetVols) {
  const need = Math.max(0, targetVols - residualCO2(tempC));
  const dextrose = need * litres * 4.01;
  return { residual: residualCO2(tempC), dextrose, sucrose: dextrose * 0.91, dme: dextrose * 1.47 };
}

// Volume you end up with when moving wort from one gravity to another by adding water or boiling.
export const volumeAtGravity = (volume, sg, targetSg) => (targetSg > 1 ? volume * (sg - 1) / (targetSg - 1) : volume);

export const strikeTemp = (ratio, grainTemp, mashTemp) => (0.41 / ratio) * (mashTemp - grainTemp) + mashTemp;

// Billions of cells for a pitch rate in million cells / ml / °P.
export const pitchCells = (litres, og, rate = 0.75) => rate * litres * sgToPlato(og);

// ---- water chemistry ---------------------------------------------------
export const IONS = ['ca', 'mg', 'na', 'cl', 'so4', 'hco3'];

// ppm of each ion added by 1 gram of salt in 1 litre of water.
export const SALTS = {
  gypsum: { name: 'Gypsum', formula: 'CaSO₄', ca: 232.8, so4: 557.7 },
  cacl2: { name: 'Calcium chloride', formula: 'CaCl₂', ca: 272.6, cl: 482.3 },
  epsom: { name: 'Epsom salt', formula: 'MgSO₄', mg: 98.6, so4: 389.6 },
  salt: { name: 'Table salt', formula: 'NaCl', na: 393.4, cl: 606.6 },
  soda: { name: 'Baking soda', formula: 'NaHCO₃', na: 273.7, hco3: 726.3 },
};

// Ion profile (ppm) after dissolving `salts` (grams of each) in `litres` of `source` water.
export function waterWithSalts(source = {}, salts = {}, litres = 0) {
  const out = Object.fromEntries(IONS.map(i => [i, num(source[i])]));
  if (litres > 0) {
    for (const [k, def] of Object.entries(SALTS)) {
      const gPerL = num(salts[k]) / litres;
      for (const i of IONS) out[i] += gPerL * (def[i] || 0);
    }
  }
  return out;
}

// Grams of each salt that bring `source` closest to `target` in `litres` of water.
// Non-negative least squares by coordinate descent: salts can only add ions, never remove them.
export function suggestSalts(source = {}, target = {}, litres = 0) {
  const weight = { ca: 1, mg: 1, na: 3, cl: 1, so4: 1, hco3: 0.2 }; // sodium is the easy one to overdo; bicarbonate matters least
  const keys = Object.keys(SALTS);
  const x = Object.fromEntries(keys.map(k => [k, 0])); // grams per litre
  const residual = i => num(target[i]) - num(source[i]) - keys.reduce((a, k) => a + x[k] * (SALTS[k][i] || 0), 0);
  for (let pass = 0; pass < 400; pass++) {
    for (const k of keys) {
      let top = 0, bottom = 0;
      for (const i of IONS) {
        const a = SALTS[k][i] || 0;
        if (!a) continue;
        top += weight[i] * a * (residual(i) + a * x[k]);
        bottom += weight[i] * a * a;
      }
      x[k] = Math.max(0, top / bottom);
    }
  }
  return Object.fromEntries(keys.map(k => [k, +(x[k] * litres).toFixed(1)]));
}

// ---- mash pH -------------------------------------------------------------
// milliequivalents of acid per millilitre at mash pH
export const ACIDS = {
  lactic80: { name: 'Lactic acid 80%', meq: 10.6 },
  lactic88: { name: 'Lactic acid 88%', meq: 11.8 },
  phos10: { name: 'Phosphoric acid 10%', meq: 1.07 },
  phos75: { name: 'Phosphoric acid 75%', meq: 12.1 },
  phos85: { name: 'Phosphoric acid 85%', meq: 14.6 },
};
const MASH_BUFFER = 45;       // mEq of acid to move 1 kg of grist by 1 pH unit
const ACID_MALT_MEQ = 333;    // mEq per kg of acidulated malt (about 3% lactic acid by weight)
export const isAcidMalt = f => /acid|sauer/i.test(f.name || '');

// Residual alkalinity (Kolbach), mEq per litre: what is left of the bicarbonate after calcium and magnesium react.
export const residualAlkalinity = w => num(w.hco3) / 61.02 - num(w.ca) / 20.04 / 3.5 - num(w.mg) / 12.15 / 7;

// Estimated mash pH. A charge balance: each malt would settle at its own pH in distilled water;
// alkalinity in the water pulls the mash up, acid pulls it down, and the grist resists with a fixed buffer.
// `diPhOf(fermentable)` gives a malt's distilled-water pH. Expect about ±0.1; check with a meter.
export function mashPh(r, water, mashWaterL, diPhOf) {
  const grains = (r.fermentables || []).filter(f => isMashed(f) && num(f.amount) > 0);
  const grist = grains.reduce((a, f) => a + num(f.amount), 0);
  const plain = grains.filter(f => !isAcidMalt(f));
  const plainKg = plain.reduce((a, f) => a + num(f.amount), 0);
  if (!grist || !plainKg || !mashWaterL) return null;
  const diPh = plain.reduce((a, f) => a + num(f.amount) * diPhOf(f), 0) / plainKg;
  const waterMeq = residualAlkalinity(water) * mashWaterL;
  const maltMeq = grains.filter(isAcidMalt).reduce((a, f) => a + num(f.amount), 0) * ACID_MALT_MEQ;
  const acid = ACIDS[r.water?.acid?.type] || ACIDS.lactic88;
  const acidMeq = num(r.water?.acid?.ml) * acid.meq;
  const ph = diPh + (waterMeq - maltMeq - acidMeq) / (MASH_BUFFER * grist);
  // Millilitres of the chosen acid that would bring the mash to `target` (0 if it is already there or below).
  const mlFor = target => Math.max(0, ((diPh - target) * MASH_BUFFER * grist + waterMeq - maltMeq) / acid.meq);
  return { ph, diPh, phNoAcid: ph + acidMeq / (MASH_BUFFER * grist), mlFor, acid };
}
