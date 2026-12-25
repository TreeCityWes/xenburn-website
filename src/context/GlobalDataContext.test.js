import { act, render, screen } from '@testing-library/react';
import { ethers } from 'ethers';
import { GlobalDataProvider, useGlobalData } from './GlobalDataContext';
import { useWallet } from './WalletContext';
import { getAddresses } from '../constants/addresses';

jest.mock('./WalletContext', () => ({ useWallet: jest.fn() }));

const zero = ethers.constants.Zero;
const provider = { _isProvider: true, getNetwork: async () => ({ chainId: 8453 }) };
const minter = {
  address: getAddresses(8453).XBURN_MINTER_ADDRESS,
  getStats: async () => ({}),
  globalBurnRank: async () => zero,
  getGlobalStats: async () => [ethers.BigNumber.from(1784), zero, zero, zero, zero],
};
const getCurrentAddresses = () => getAddresses(8453);
const fetchBalances = async () => {};
const nftContract = { address: getAddresses(8453).XBURN_NFT_ADDRESS, balanceOf: async () => zero };
const wallet = (ready) => ({
  account: '0x000000000000000000000000000000000000dEaD',
  provider,
  selectedChainId: 8453,
  getCurrentAddresses,
  isConnected: true,
  isLoadingContracts: !ready,
  xburnMinterContract: ready ? minter : null,
  nftContract: ready ? nftContract : null,
  fetchBalances,
});

const Probe = () => {
  const { stats, setActiveTab } = useGlobalData();
  return <button onClick={() => setActiveTab('stats')}>{`AMP ${stats.data?.currentAMP ?? '...'}`}</button>;
};

test('stats load as soon as contracts are ready and survive a tab change', async () => {
  ['log', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  global.fetch = jest.fn(async () => ({ ok: false, status: 503, statusText: '', text: async () => '' }));
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
  const ui = () => <GlobalDataProvider><Probe /></GlobalDataProvider>;

  // The page always renders once before the contracts exist
  useWallet.mockReturnValue(wallet(false));
  const { rerender } = render(ui());
  await settle();
  useWallet.mockReturnValue(wallet(true));
  rerender(ui());
  await settle();
  expect(screen.getByRole('button')).toHaveTextContent('AMP 1784');

  screen.getByRole('button').click();
  await settle();
  expect(screen.getByRole('button')).toHaveTextContent('AMP 1784');
});
