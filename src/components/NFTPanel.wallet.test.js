import { act, fireEvent, render, screen } from '@testing-library/react';
import { ethers } from 'ethers';
import { toast, Toaster } from 'react-hot-toast';
import { NFTPanel } from './NFTPanel';
import { GlobalDataProvider, useGlobalData } from '../context/GlobalDataContext';
import { useWallet } from '../context/WalletContext';
import { getAddresses } from '../constants/addresses';

// The real panel and data provider together. Only the wallet is replaced.
jest.mock('../context/WalletContext', () => ({ useWallet: jest.fn() }));

const [BASE, PULSECHAIN] = [8453, 369];
const [ALICE, BOB] = ['0x000000000000000000000000000000000000dEaD', '0x0000000000000000000000000000000000000B0b'];
const big = ethers.BigNumber.from;
const inDays = (days) => big(Math.floor(Date.now() / 1000) + days * 86400);

let live; // what the wallet itself reports, which can be ahead of the page
let sent;
let wait;
let holdNextList;

const createWallet = ({ chainId, account, matured = false, tokenIds = [12], nftAddress = getAddresses(chainId).XBURN_NFT_ADDRESS }) => {
  const addresses = { ...getAddresses(chainId), XBURN_NFT_ADDRESS: nftAddress };
  const provider = { _isProvider: true, getBlock: async () => ({ timestamp: inDays(0).toNumber() }), getNetwork: async () => ({ chainId: live.chainId }), getSigner: () => ({}) };
  const send = (method) => async (...args) => {
    sent.push({ method, args, chainId: live.chainId, account: live.account });
    return { hash: '0xabc', wait };
  };
  const minter = {
    address: addresses.XBURN_MINTER_ADDRESS,
    provider,
    signer: { getAddress: async () => live.account },
    callStatic: { emergencyEnd: async () => {}, claimLockedXBURN: async () => {} },
    emergencyEnd: send('emergencyEnd'),
    claimLockedXBURN: send('claimLockedXBURN'),
    getTokenStats: async () => ({ isClaimable: matured, isClaimed: false, maturityTs: inDays(matured ? -1 : 100) }),
    getStats: async () => ({}),
    globalBurnRank: async () => big(0),
    getGlobalStats: async () => [big(0), big(0), big(0), big(0), big(0)],
  };
  minter.connect = () => minter;
  // Unless a test says otherwise, every chain, account and contract here has an NFT #12
  const nft = {
    address: nftAddress,
    balanceOf: async () => big(tokenIds.length),
    tokenOfOwnerByIndex: async (_owner, index) => {
      if (holdNextList) { const hold = holdNextList; holdNextList = null; await hold; }
      return big(tokenIds[index]);
    },
    ownerOf: async () => account,
    getLockDetails: async () => ({
      xenAmount: big(1), maturityTs: inDays(matured ? -1 : 100), ampSnapshot: big(1), termDays: big(100), claimed: false,
      rewardAmount: ethers.utils.parseEther(String(chainId)), baseMint: ethers.utils.parseEther('5'), owner: account,
    }),
    tokenURI: async () => 'none',
  };
  return {
    account, provider, selectedChainId: chainId, isConnected: true, isLoadingContracts: false,
    getCurrentAddresses: () => addresses, xburnMinterContract: minter, nftContract: nft, fetchBalances: async () => {},
  };
};

const ui = () => <><Toaster /><GlobalDataProvider><NFTPanel /></GlobalDataProvider></>;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

const start = async (options) => {
  live = { chainId: options.chainId, account: options.account };
  const wallet = createWallet(options);
  useWallet.mockReturnValue(wallet);
  const { rerender } = render(ui());
  await settle();
  const useNext = async (next) => {
    useWallet.mockReturnValue(next);
    rerender(ui());
    await settle();
  };
  return { wallet, useNext };
};
const passMaturity = () => {
  const later = Date.now() + 101 * 86400 * 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => later);
};
const openDialog = () => {
  fireEvent.click(screen.getByRole('button', { name: /emergency end/i }));
  return screen.getByRole('dialog');
};

afterEach(() => jest.restoreAllMocks());

beforeEach(() => {
  toast.remove(); // notifications outlive a test
  sent = [];
  wait = async () => ({ status: 1 });
  holdNextList = null;
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  ['log', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
  global.fetch = async () => ({ ok: false, status: 503, statusText: '', text: async () => '' });
});

test.each([
  ['network', { chainId: PULSECHAIN, account: ALICE }],
  ['account', { chainId: BASE, account: BOB }],
  ['NFT contract', { chainId: BASE, account: ALICE, nftAddress: '0x00000000000000000000000000000000000000C1' }],
])('the Emergency End dialog closes when the %s changes, and stays closed after changing back', async (_name, next) => {
  const { wallet, useNext } = await start({ chainId: BASE, account: ALICE });
  openDialog();
  live = { chainId: next.chainId, account: next.account };
  await useNext(createWallet(next));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  live = { chainId: BASE, account: ALICE };
  await useNext(wallet);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(sent).toEqual([]);
});

test.each([
  ['network', { chainId: PULSECHAIN, account: ALICE }, /different network/],
  ['account', { chainId: BASE, account: BOB }, /different account/],
])('End early sends nothing when the wallet has switched %s but the page has not caught up', async (_name, next, message) => {
  await start({ chainId: BASE, account: ALICE });
  openDialog();
  live = next;
  fireEvent.click(screen.getByRole('button', { name: 'End early' }));
  expect(await screen.findByText(message)).toBeInTheDocument();
  expect(sent).toEqual([]);
});

test('a slow load from the previous network cannot leave an NFT that is claimed on the new one', async () => {
  let release;
  holdNextList = new Promise((resolve) => { release = resolve; });
  const { useNext } = await start({ chainId: BASE, account: ALICE, matured: true });
  live = { chainId: PULSECHAIN, account: ALICE };
  await useNext(createWallet({ chainId: PULSECHAIN, account: ALICE, matured: true }));
  await act(async () => { release(); });
  expect(await screen.findByText(`${PULSECHAIN} XBURN`)).toBeInTheDocument();
  expect(screen.queryByText('8,453 XBURN')).not.toBeInTheDocument();
});

test('a claim that finishes after a network switch leaves the new network alone', async () => {
  let finish;
  wait = () => new Promise((resolve) => { finish = () => resolve({ status: 1 }); });
  const { useNext } = await start({ chainId: BASE, account: ALICE, matured: true });
  fireEvent.click(screen.getByRole('button', { name: 'Claim Rewards' }));
  await settle();
  live = { chainId: PULSECHAIN, account: ALICE };
  await useNext(createWallet({ chainId: PULSECHAIN, account: ALICE, matured: true }));
  await act(async () => { finish(); });
  await settle();
  expect(screen.getByText(`${PULSECHAIN} XBURN`)).toBeInTheDocument();
});

test('a claim that empties one account leaves the NFTs of the account switched to', async () => {
  let finish;
  wait = () => new Promise((resolve) => { finish = () => resolve({ status: 1 }); });
  const tokenIds = [12];
  const { useNext } = await start({ chainId: BASE, account: ALICE, matured: true, tokenIds });
  fireEvent.click(screen.getByRole('button', { name: 'Claim Rewards' }));
  await settle();
  live = { chainId: BASE, account: BOB };
  await useNext(createWallet({ chainId: BASE, account: BOB, matured: true, tokenIds: [34] }));
  tokenIds.pop();
  await act(async () => { finish(); });
  await settle();
  expect(screen.getByText('NFT #34 Details')).toBeInTheDocument();
});

test('a load that fails after a network switch does not show its error on the new network', async () => {
  let fail;
  holdNextList = new Promise((_resolve, reject) => { fail = () => reject(new Error('network changed')); });
  const { useNext } = await start({ chainId: BASE, account: ALICE });
  live = { chainId: PULSECHAIN, account: ALICE };
  await useNext(createWallet({ chainId: PULSECHAIN, account: ALICE, tokenIds: [34] }));
  await act(async () => { fail(); });
  await settle();
  expect(screen.getByText('NFT #34 Details')).toBeInTheDocument();
});

test('an NFT picked just before an account switch does not replace the new account\'s NFT', async () => {
  const { wallet, useNext } = await start({ chainId: BASE, account: ALICE, tokenIds: [12, 13] });
  let release;
  const { ownerOf } = wallet.nftContract;
  wallet.nftContract.ownerOf = async (id) => { await new Promise((resolve) => { release = resolve; }); return ownerOf(id); };
  fireEvent.change(screen.getByLabelText('Select NFT:'), { target: { value: '13' } });
  live = { chainId: BASE, account: BOB };
  await useNext(createWallet({ chainId: BASE, account: BOB, tokenIds: [34] }));
  await act(async () => { release(); });
  await settle();
  expect(screen.getByText('NFT #34 Details')).toBeInTheDocument();
});

test('the claimed NFT stays selected after the list reloads', async () => {
  await start({ chainId: BASE, account: ALICE, matured: true, tokenIds: [12, 13, 14] });
  fireEvent.change(screen.getByLabelText('Select NFT:'), { target: { value: '13' } });
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Claim Rewards' }));
  await settle();
  expect(sent).toMatchObject([{ method: 'claimLockedXBURN', args: ['13'] }]);
  expect(screen.getByLabelText('Select NFT:')).toHaveValue('13');
  expect(screen.getByText('NFT #13 Details')).toBeInTheDocument();
});

test('the first NFT is selected when the claimed one is no longer in the list', async () => {
  const tokenIds = [12, 13];
  await start({ chainId: BASE, account: ALICE, matured: true, tokenIds });
  fireEvent.change(screen.getByLabelText('Select NFT:'), { target: { value: '13' } });
  await settle();
  wait = async () => { tokenIds.pop(); return { status: 1 }; };
  fireEvent.click(screen.getByRole('button', { name: 'Claim Rewards' }));
  await settle();
  expect(screen.getByLabelText('Select NFT:')).toHaveValue('12');
  expect(screen.getByText('NFT #12 Details')).toBeInTheDocument();
});

test.each([
  ['Emergency End is clicked', () => {}, /emergency end/i],
  ['End early is confirmed', openDialog, 'End early'],
])('an NFT that has matured by the time %s can be claimed instead', async (_name, before, button) => {
  await start({ chainId: BASE, account: ALICE });
  before();
  passMaturity();
  fireEvent.click(screen.getByRole('button', { name: button }));
  await settle();
  expect(screen.getByText(/NFT #12 has matured/)).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Claim Rewards' })).toBeInTheDocument();
  expect(sent).toEqual([]);
});

test.each(['claimNFT', 'emergencyEndNFT'])('%s refuses NFT details loaded for another network', async (action) => {
  live = { chainId: PULSECHAIN, account: ALICE };
  useWallet.mockReturnValue(createWallet(live));
  let data;
  const Probe = () => { data = useGlobalData(); return null; };
  render(<GlobalDataProvider><Probe /></GlobalDataProvider>);
  await settle();
  const loadedFor = { chainId: BASE, account: ALICE, contract: getAddresses(PULSECHAIN).XBURN_NFT_ADDRESS };
  await expect(data[action]('12', loadedFor)).rejects.toThrow(/changed after this NFT was loaded/);
  expect(sent).toEqual([]);
});

test('End early and Claim send the same transaction as before when nothing changed', async () => {
  const { useNext } = await start({ chainId: BASE, account: ALICE });
  openDialog();
  fireEvent.click(screen.getByRole('button', { name: 'End early' }));
  expect(await screen.findByText('NFT #12 ended.')).toBeInTheDocument();
  await useNext(createWallet({ chainId: PULSECHAIN, account: ALICE, matured: true }));
  live = { chainId: PULSECHAIN, account: ALICE };
  await settle();
  fireEvent.click(await screen.findByRole('button', { name: 'Claim Rewards' }));
  expect(await screen.findByText('NFT #12 claimed.')).toBeInTheDocument();
  expect(sent).toEqual([
    { method: 'emergencyEnd', args: ['12'], chainId: BASE, account: ALICE },
    { method: 'claimLockedXBURN', args: ['12'], chainId: PULSECHAIN, account: ALICE },
  ]);
});

const replaced = (fields) => async () => {
  throw Object.assign(new Error('transaction was replaced'), { code: 'TRANSACTION_REPLACED', ...fields });
};
const actions = {
  claim: { matured: true, buttons: ['Claim Rewards'], success: 'NFT #12 claimed.', failure: 'Claim failed.' },
  'early end': { matured: false, buttons: [/emergency end/i, 'End early'], success: 'NFT #12 ended.', failure: 'Emergency End failed.' },
};
describe.each(Object.keys(actions))('%s', (name) => {
  const { matured, buttons, success, failure } = actions[name];
  test.each([
    ['sped up and succeeded', { reason: 'repriced', cancelled: false, receipt: { status: 1 } }, success],
    ['sped up but reverted', { reason: 'repriced', cancelled: false, receipt: { status: 0 } }, `${failure} The transaction was resubmitted with a new fee, but failed on the network.`],
    ['cancelled', { reason: 'cancelled', cancelled: true, receipt: { status: 1 } }, `${failure} The transaction was cancelled in your wallet.`],
    ['replaced by another transaction', { reason: 'replaced', cancelled: true, receipt: { status: 1 } }, `${failure} The transaction was replaced by a different one from your wallet. Check your wallet activity before trying again.`],
  ])('says when it was %s', async (_case, fields, message) => {
    wait = replaced(fields);
    await start({ chainId: BASE, account: ALICE, matured });
    buttons.forEach((button) => fireEvent.click(screen.getByRole('button', { name: button })));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect([success, failure].flatMap((text) => screen.queryAllByText((shown) => shown.startsWith(text)))).toHaveLength(1);
  });
});

test.each([0, -1, 3600, 100 * 86400 + 600, null, 'invalid'])('Emergency End blocks unsafe chain time (%s seconds left)', async remaining => {
  const { wallet } = await start({ chainId: BASE, account: ALICE });
  openDialog();
  expect(screen.getByText(/mined after maturity/)).toBeInTheDocument();
  const maturityTs = inDays(100);
  wallet.xburnMinterContract.getTokenStats = async () => ({ maturityTs, isClaimed: false, isClaimable: false });
  wallet.provider.getBlock = jest.fn(async () => remaining === null ? null : { timestamp: maturityTs.toNumber() - remaining });
  fireEvent.click(screen.getByRole('button', { name: 'End early' }));
  await settle();
  expect(wallet.provider.getBlock).toHaveBeenCalledWith('latest');
  expect(sent).toEqual([]);
  expect(screen.getByText(/Cannot verify more than one hour/)).toBeInTheDocument();
});
