import { render, screen } from '@testing-library/react';
import { StatsPanel } from './index';
import { useGlobalData } from '../../context/GlobalDataContext';

jest.mock('../../context/GlobalDataContext', () => ({ useGlobalData: jest.fn() }));

const stats = {
  totalXenBurned: '2000000',
  totalXburnMinted: '500',
  totalXburnBurned: '0',
  xenSupply: '3000000000',
  xburnSupply: '1500000',
};

const show = (overrides = {}) => {
  useGlobalData.mockReturnValue({
    balances: {}, stats: { data: stats }, xenPrice: '0.001', xburnPrice: '2', poolTvl: '1234',
    totalNFTs: 0, loading: false, error: null, loadStats: () => {}, fetchDexScreenerData: () => {}, ...overrides,
  });
  render(<StatsPanel />);
};
// The value sits next to its label
// eslint-disable-next-line testing-library/no-node-access
const value = (label) => screen.getByText(label).nextSibling.textContent;

beforeEach(() => { jest.spyOn(console, 'log').mockImplementation(() => {}); });

test('supplies come from the contracts and dollar values from the prices', () => {
  show();
  expect(value('XEN Total Supply')).toBe('3.00B');
  expect(value('XBURN Total Supply')).toBe('1.50M');
  expect(value('Value XEN Burned')).toBe('$2,000');
  expect(value('XBURN Market Cap')).toBe('$1,000');
  expect(value('Contract LP Value')).toBe('$1,234');
  // Nothing burned at a known price is a real zero
  expect(value('Value XBURN Burned')).toBe('$0');
});

test('values that could not be loaded are not shown as zero', () => {
  show({ xburnPrice: '0', poolTvl: '0', stats: { data: { ...stats, xenSupply: null, xburnSupply: null } } });
  ['XBURN Price', 'Contract LP Value', 'XEN Total Supply', 'XBURN Total Supply', 'Value XBURN Burned', 'XBURN Market Cap']
    .forEach((label) => expect(value(label)).toBe('Unavailable'));
  expect(value('Value XEN Burned')).toBe('$2,000');
});

test('missing values are not called unavailable while still loading', () => {
  show({ xburnPrice: '0', loading: true });
  expect(value('XBURN Price')).toBe('...');
});
