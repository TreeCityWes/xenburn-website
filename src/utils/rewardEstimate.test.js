import { ethers } from 'ethers';
import vectors from './__fixtures__/rewardVectors.json';
import { REWARD_ROUNDING, estimateReward, formatEstimate, formatMultiplier } from './rewardEstimate';

const baseTerms = { currentAMP: 1784, ampStart: 2397, baseRatio: 1000000, maxTermDays: 3650 };

describe('estimateReward', () => {
  test('has contract results for every chain it supports', () => {
    const tested = new Set(vectors.runs.map((run) => String(run.chainId)));
    expect([...tested].sort()).toEqual(Object.keys(REWARD_ROUNDING).sort());
  });

  test.each(vectors.runs.map((run) => [run.chainId, run.terms.currentAMP, run]))(
    'matches the contract to the last digit on chain %i at AMP %i',
    (chainId, _amp, run) => {
      const estimates = vectors.cases.map(({ amount, termDays }) =>
        estimateReward({ amount, termDays, chainId, terms: run.terms }).total.toString()
      );
      expect(estimates).toEqual(run.rewards);
    }
  );

  test.each([
    ['a chain that was never checked', { chainId: 11155111 }],
    ['no contract values', { terms: null }],
    ['a zero starting AMP', { terms: { ...baseTerms, ampStart: 0 } }],
    ['an empty amount', { amount: '' }],
    ['a lone decimal point', { amount: '.' }],
    ['zero', { amount: '0' }],
    ['more than 18 decimals', { amount: '1.1234567890123456789' }],
    ['a term over the maximum', { termDays: 3651 }],
  ])('gives no estimate for %s', (_name, override) => {
    expect(estimateReward({ amount: '1000000', termDays: 0, chainId: 8453, terms: baseTerms, ...override })).toBeNull();
  });
});

test('formatting rounds down', () => {
  expect(formatEstimate(ethers.utils.parseUnits('1234567.89999', 18))).toBe('1,234,567.8999');
  expect(formatEstimate(ethers.utils.parseUnits('5', 18))).toBe('5.0000');
  const { parseUnits } = ethers.utils;
  expect(formatMultiplier({ base: parseUnits('1', 18), total: parseUnits('1.75999', 18) })).toBe('1.7599');
  expect(formatMultiplier({ base: parseUnits('3', 18), total: parseUnits('3', 18) })).toBe('1.0000');
});
