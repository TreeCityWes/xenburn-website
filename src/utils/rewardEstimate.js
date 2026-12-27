import { ethers } from 'ethers';

const { BigNumber } = ethers;

/**
 * The deployed minters share one reward formula but round it differently:
 *   'percent' - term and AMP are each cut down to a whole percentage first
 *   'exact'   - one division at the end
 * Each entry was checked against burnXEN results from that chain's contract
 * (see __fixtures__/rewardVectors.json). A chain that is not listed gets no estimate.
 */
export const REWARD_ROUNDING = {
  1: 'exact',
  10: 'percent',
  56: 'exact',
  137: 'exact',
  369: 'exact',
  8453: 'percent',
  43114: 'exact',
};

/**
 * Estimates the XBURN a lock would earn, in the same integer maths the contract uses.
 * @param {Object} input
 * @param {string} input.amount - XEN amount as typed, e.g. "5000000.5"
 * @param {number} input.termDays - Lock length in days
 * @param {number} input.chainId
 * @param {Object} input.terms - Values read from the contract: currentAMP, ampStart, baseRatio, maxTermDays
 * @returns {{base: BigNumber, bonus: BigNumber, total: BigNumber}|null} null when no estimate can be made
 */
export const estimateReward = ({ amount, termDays, chainId, terms }) => {
  const rounding = REWARD_ROUNDING[chainId];
  if (!rounding || !terms || !(terms.ampStart > 0) || !(terms.baseRatio > 0) || !(terms.maxTermDays > 0)) {
    return null;
  }
  if (!Number.isInteger(termDays) || termDays < 0 || termDays > terms.maxTermDays) return null;

  let amountWei;
  try {
    amountWei = ethers.utils.parseUnits(String(amount), 18);
  } catch {
    return null;
  }
  if (amountWei.lte(0)) return null;

  const base = amountWei.div(terms.baseRatio);
  const bonus = rounding === 'percent'
    ? base
        .mul(BigNumber.from(termDays).mul(100).div(terms.maxTermDays))
        .mul(BigNumber.from(terms.currentAMP).mul(100).div(terms.ampStart))
        .div(10000)
    : base.mul(termDays).mul(terms.currentAMP).div(BigNumber.from(terms.maxTermDays).mul(terms.ampStart));

  return { base, bonus, total: base.add(bonus) };
};

/**
 * Formats a token amount rounded down, so an estimate never reads higher than it is.
 */
export const formatEstimate = (value, decimals = 4) => {
  const [whole, fraction = ''] = ethers.utils.formatUnits(value, 18).split('.');
  return `${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${fraction.padEnd(decimals, '0').slice(0, decimals)}`;
};

/** Total reward divided by base reward, rounded down to 4 decimals. */
export const formatMultiplier = ({ base, total }) => {
  if (base.isZero()) return '1.0000';
  return ethers.utils.formatUnits(total.mul(10000).div(base), 4).replace(/\.(\d*)$/, (_, d) => `.${d.padEnd(4, '0')}`);
};
