/**
 * The coefficients of the Compression Estimators tier of the Compress size estimate, one fit per
 * source codec:
 *
 *   ln(size ratio at the anchor setting) = b[0] + b[1]·ln(density) + b[2]·QP
 *                                          + b[3]·ln(duration s) + b[4]·ln(packet share)
 *
 * `range` is what the fit saw: a file outside it is not extrapolated, it falls back to the
 * density tier and is flagged low confidence. A codec with no entry always uses the density tier.
 *
 * The table is empty until it is fitted on real clips with `scripts/fit-estimators.py` (the
 * recipe is in `docs/agent/areas/compress.md`); a fit made on generated media would only say how
 * ffmpeg's test patterns compress.
 */
export type EstimatorFit = {
  b: [number, number, number, number, number];
  range: { density: [number, number]; qp: [number, number] };
};

export const ESTIMATOR_FIT: Record<string, EstimatorFit | undefined> = {};
