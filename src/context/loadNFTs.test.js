import { act, render, screen } from '@testing-library/react';
import { ethers } from 'ethers';
import { GlobalDataProvider, useGlobalData } from './GlobalDataContext';
import { useWallet } from './WalletContext';
import { getAddresses } from '../constants/addresses';

jest.mock('./WalletContext', () => ({ useWallet: jest.fn() }));

const OWNED = 24;
const { Zero } = ethers.constants;

const Probe = () => {
  const { nfts, totalNFTs, nftError } = useGlobalData();
  return <p>{nftError || `${nfts[0]?.allTokenIds.join(',')} of ${totalNFTs}`}</p>;
};

const load = async (tokenOfOwnerByIndex) => {
  const addresses = getAddresses(137);
  useWallet.mockReturnValue({
    account: '0x000000000000000000000000000000000000dEaD',
    provider: { _isProvider: true, getNetwork: async () => ({ chainId: 137 }) },
    selectedChainId: 137,
    getCurrentAddresses: useWallet.getCurrentAddresses,
    isConnected: true,
    isLoadingContracts: false,
    fetchBalances: useWallet.fetchBalances,
    xburnMinterContract: { address: addresses.XBURN_MINTER_ADDRESS, getTokenStats: async () => ({ isClaimable: false }) },
    nftContract: {
      address: addresses.XBURN_NFT_ADDRESS,
      balanceOf: async () => ethers.BigNumber.from(OWNED),
      tokenOfOwnerByIndex,
      ownerOf: async () => '0x000000000000000000000000000000000000dEaD',
      getLockDetails: async () => ({
        xenAmount: Zero, maturityTs: Zero, ampSnapshot: Zero, termDays: Zero, claimed: false, rewardAmount: Zero, baseMint: Zero, owner: '0x000000000000000000000000000000000000dEaD',
      }),
    },
  });
  render(<GlobalDataProvider><Probe /></GlobalDataProvider>);
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
};

beforeEach(() => {
  ['log', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  global.fetch = async () => ({ ok: false, status: 503, statusText: '', text: async () => '' });
  useWallet.getCurrentAddresses = () => getAddresses(137);
  useWallet.fetchBalances = async () => {};
});

const ids = Array.from({ length: OWNED }, (_, i) => 100 + i);

test('every NFT is listed when an account owns more than 20', async () => {
  await load(async (_owner, index) => ethers.BigNumber.from(100 + index));
  expect(screen.getByText(`${ids.join(',')} of ${OWNED}`)).toBeInTheDocument();
});

test('a failed read is retried, and one that keeps failing leaves the rest listed', async () => {
  let failedOnce = false;
  await load(async (_owner, index) => {
    if (index === 22) throw new Error('RPC error');
    if (index === 3 && !failedOnce) { failedOnce = true; throw new Error('RPC error'); }
    return ethers.BigNumber.from(100 + index);
  });
  expect(screen.getByText(`${ids.filter((id) => id !== 122).join(',')} of ${OWNED}`)).toBeInTheDocument();
});
