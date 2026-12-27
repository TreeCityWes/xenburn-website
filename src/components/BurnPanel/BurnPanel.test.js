import { act, fireEvent, render, screen } from '@testing-library/react';
import { ethers } from 'ethers';
import BurnPanel from '../BurnPanel';
import { useWallet } from '../../context/WalletContext';
import { getAddresses } from '../../constants/addresses';

jest.mock('../../context/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../FireParticles', () => () => null);

const { BigNumber } = ethers;
const wei = (value) => ethers.utils.parseUnits(value, 18);

const fakeMinter = (chainId, { amp, ampStart = 2397, pending = '0' }) => {
  const contract = {
    address: getAddresses(chainId).XBURN_MINTER_ADDRESS,
    provider: { getNetwork: jest.fn().mockResolvedValue({ chainId }) },
    getGlobalStats: jest.fn().mockResolvedValue({ currentAMP: BigNumber.from(amp) }),
    AMP_START: jest.fn().mockResolvedValue(BigNumber.from(ampStart)),
    BASE_RATIO: jest.fn().mockResolvedValue(BigNumber.from(1000000)),
    MAX_TERM: jest.fn().mockResolvedValue(BigNumber.from(3650 * 86400)),
    getAccumulationProgress: jest.fn().mockResolvedValue({
      accumulated: wei(pending),
      threshold: wei('500000000'),
      percentage: BigNumber.from(0),
    }),
  };
  return contract;
};

const wallet = (chainId, minter) => {
  useWallet.mockReturnValue({
    account: '0x000000000000000000000000000000000000dEaD',
    signer: {},
    provider: minter.provider,
    selectedChainId: chainId,
    xenBalance: '9000000.0',
    xburnBalance: '0.0',
    xenApprovalRaw: wei('9000000'),
    xburnApprovalRaw: wei('0'),
    xburnMinterContract: minter,
    getCurrentAddresses: () => getAddresses(chainId),
  });
};

const enterBurn = (amount, term) => {
  fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: amount } });
  fireEvent.change(screen.getByPlaceholderText('0 days'), { target: { value: term } });
};

beforeEach(() => {
  localStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('the estimate uses the current AMP from the contract', async () => {
  wallet(8453, fakeMinter(8453, { amp: 1784 }));
  render(<BurnPanel />);
  enterBurn('5000000', '3650');

  expect(await screen.findByText('Multiplier: 1.7400x')).toBeInTheDocument();
  expect(screen.getByText('8.7000 XBURN')).toBeInTheDocument();
});

test('no number is shown when the contract cannot be read, and burning stays possible', async () => {
  jest.useFakeTimers();
  const minter = fakeMinter(8453, { amp: 1784 });
  minter.getGlobalStats.mockRejectedValue(new Error('RPC down'));
  wallet(8453, minter);
  render(<BurnPanel />);
  enterBurn('5000000', '3650');
  expect(screen.getByText('Loading estimate...')).toBeInTheDocument();

  for (let i = 0; i < 3; i += 1) {
    // eslint-disable-next-line no-loop-func
    await act(async () => { jest.advanceTimersByTime(3000); });
  }

  expect(screen.getByText('Estimate unavailable')).toBeInTheDocument();
  expect(screen.getByText('Multiplier: estimate unavailable')).toBeInTheDocument();
  expect(screen.queryByText('Estimated Total XBURN')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'BURN XEN NOW' })).toBeEnabled();
});

test('no estimate is made from a wallet that is on another network', async () => {
  jest.useFakeTimers();
  const minter = fakeMinter(8453, { amp: 1784 });
  minter.provider.getNetwork.mockResolvedValue({ chainId: 369 });
  wallet(8453, minter);
  render(<BurnPanel />);
  for (let i = 0; i < 3; i += 1) {
    // eslint-disable-next-line no-loop-func
    await act(async () => { jest.advanceTimersByTime(3000); });
  }
  expect(screen.getByText('Estimate unavailable')).toBeInTheDocument();
});

test('switching network replaces the estimate and the swap progress', async () => {
  wallet(1, fakeMinter(1, { amp: 1818, pending: '500000000' }));
  const { rerender } = render(<BurnPanel />);
  enterBurn('5000000', '365');
  expect(await screen.findByText('Multiplier: 1.0758x')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Swap & Burn'));
  expect(await screen.findByText('Accumulation threshold reached')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'SWAP & BURN NOW' })).toBeDisabled();
  expect(screen.getByText(/reliable quote is unavailable/)).toBeInTheDocument();

  // Optimism started at AMP 1 and has not reached the threshold
  wallet(10, fakeMinter(10, { amp: 1, ampStart: 1, pending: '132240496' }));
  rerender(<BurnPanel />);
  expect(screen.getByRole('button', { name: 'SWAP & BURN NOW' })).toBeDisabled();
  expect(await screen.findByText('132240496.00')).toBeInTheDocument();

  fireEvent.click(screen.getByText('Burn XEN'));
  enterBurn('5000000', '365');
  expect(await screen.findByText('Multiplier: 1.1000x')).toBeInTheDocument();
});
