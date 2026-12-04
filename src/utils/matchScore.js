import { normalizeToArray } from "./collections";

// Each outcome has an importance level from -2 to 2, set with the + and - buttons and saved as Outcome.weight.
// For the match score a level counts as 2^level, so each step doubles the importance.
export const MIN_WEIGHT = -2;
export const MAX_WEIGHT = 2;

export const WEIGHT_LABELS = {
  [-2]: "Minor",
  [-1]: "Less important",
  0: "Normal",
  1: "Important",
  2: "Essential",
};

// A crosswalk at or above this share of the course's weighted outcomes counts as a match.
export const MATCH_THRESHOLD = 0.7;

export const clampWeight = (value) => {
  const weight = Math.round(Number(value));
  return Number.isFinite(weight) ? Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, weight)) : 0;
};

export const weightMultiplier = (weight) => 2 ** clampWeight(weight ?? 0);

// Classes that color a card's border by importance: red, yellow, grey, blue, green for -2 to 2 (styles in WeightControl.css).
export const weightClassName = (weight) => `weighted-card weight-level-${clampWeight(weight ?? 0)}`;

// How much of the CUNY course the learning experience covers, weighted by importance.
//
// Each course outcome can earn up to its own multiplier. How much it earns depends on how strongly it is matched: the
// multipliers of the learning experience outcomes dropped on it are added up, capped at 1. So one normal outcome (1)
// covers it fully, a minor one (0.25) covers a quarter, and two less-important ones (0.5 + 0.5) cover it fully.
//
//   score = sum over course outcomes of (course multiplier x match strength) / sum of all course multipliers
//
// courseRows and certRows are outcome rows in display order; matchesByRow maps "drop-<course index>" to
// ["cert-<learning experience index>", ...], as on the crosswalk page.
export const computeMatchScore = ({ courseRows = [], certRows = [], matchesByRow = {} }) => {
  let possible = 0;
  let earned = 0;

  courseRows.forEach((row, index) => {
    const courseMultiplier = weightMultiplier(row?.weight);
    const strength = normalizeToArray(matchesByRow[`drop-${index}`])
      .map((id) => certRows[Number(String(id).replace("cert-", ""))])
      .filter(Boolean)
      .reduce((sum, certRow) => sum + weightMultiplier(certRow.weight), 0);

    possible += courseMultiplier;
    earned += courseMultiplier * Math.min(1, strength);
  });

  return { score: possible > 0 ? earned / possible : 0, earned, possible };
};
