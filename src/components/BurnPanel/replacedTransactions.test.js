import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ethers } from 'ethers';
import { toast, Toaster } from 'react-hot-toast';
import BurnPanel from './BurnPanel';
import { BurnPanelContext } from './BurnPanelContext';
import { useWallet } from '../../context/WalletContext';
import { getAddresses } from '../../constants/addresses';

jest.mock('../../context/WalletContext', () => ({ useWallet: jest.fn() }));
jest.mock('../FireParticles', () => () => null);
jest.mock('../../context/GlobalDataContext', () => ({ useGlobalData: () => ({ stats: { data: {} } }) }));

const ACCOUNT = '0x000000000000000000000000000000000000dEaD';
const wei = (value) => ethers.utils.parseUnits(value, 18);
const replaced = (fields) => Object.assign(new Error('transaction was replaced'), { code: 'TRANSACTION_REPLACED', ...fields });
const spedUp = (status) => replaced({ reason: 'repriced', cancelled: false, receipt: { status } });

// Every transaction gets a hash, then `wait` settles as given
const show = ({ tab, approved, waitError, signerAccount = ACCOUNT }) => {
  const send = jest.fn(async () => ({ hash: '0xabc', wait: async () => { throw waitError; } }));
  const contract = (address) => {
    const it = {
      address,
      provider: { getNetwork: async () => ({ chainId: 8453 }) },
      signer: { getAddress: async () => signerAccount },
      callStatic: { approve: async () => true, burnXEN: async () => {}, burnXburn: async () => {}, swapXenForXburn: async () => {} },
      burnXEN: send, burnXburn: send, swapXenForXburn: send, approve: send,
      getAccumulationProgress: async () => ({ accumulated: wei('600'), threshold: wei('500'), percentage: ethers.constants.Zero }),
      getGlobalStats: async () => ({ currentAMP: ethers.BigNumber.from(1784) }),
      AMP_START: async () => ethers.BigNumber.from(2397),
      BASE_RATIO: async () => ethers.BigNumber.from(1000000),
      MAX_TERM: async () => ethers.BigNumber.from(3650 * 86400),
    };
    it.connect = () => it;
    return it;
  };
  const addresses = getAddresses(8453);
  const allowance = wei(approved ? '9000000' : '0');
  const wallet = {
    account: ACCOUNT,
    signer: {},
    provider: { getNetwork: async () => ({ chainId: 8453 }), getGasPrice: async () => ethers.BigNumber.from(100) },
    selectedChainId: 8453,
    xenBalance: '9000000.0',
    xburnBalance: '9000000.0',
    xenApprovalRaw: allowance,
    xburnApprovalRaw: allowance,
    xburnMinterContract: contract(addresses.XBURN_MINTER_ADDRESS),
    xburnTokenContract: contract(addresses.XBURN_TOKEN_ADDRESS),
    xenContract: contract(addresses.XEN_ADDRESS),
    getCurrentAddresses: () => addresses,
    fetchBalances: async () => {},
  };
  useWallet.mockReturnValue(wallet);
  render(
    <BurnPanelContext.Provider value={{ activeTab: tab, setActiveTab: () => {} }}>
      <Toaster />
      <BurnPanel />
    </BurnPanelContext.Provider>
  );
  return send;
};

const press = async (name, value = '5000000') => {
  const amount = screen.queryAllByRole('textbox')[0];
  if (amount) {
    fireEvent.change(amount, { target: { value } });
    fireEvent.blur(amount);
    expect(amount).toHaveValue(value);
  }
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return button;
};

beforeEach(() => {
  toast.remove(); // notifications outlive a test
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  ['log', 'warn', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
});

const actions = [
  ['burning XEN', { tab: 'burnXEN', approved: true }, 'BURN XEN NOW', /XEN burned successfully/, /^Burn failed: .*failed on the network/],
  ['approving XEN', { tab: 'burnXEN', approved: false }, 'APPROVE XEN', /approved successfully/, /^Approval failed: .*failed on the network/],
  ['burning XBURN', { tab: 'burnXBURN', approved: false }, /^BURN XBURN/, /XBURN burned successfully/, /^Error burning XBURN: .*failed on the network/],
];

test.each(actions)('%s stays locked across a form remount until the receipt arrives', async (_name, setup, button, success) => {
  const send = show(setup);
  let confirm;
  const receipt = new Promise(resolve => { confirm = resolve; });
  const wait = jest.fn(() => receipt);
  send.mockResolvedValueOnce({ hash: '0xabc', wait });
  await press(button);
  await waitFor(() => expect(wait).toHaveBeenCalledTimes(1));
  cleanup();
  const second = show(setup);
  const amount = screen.getAllByRole('textbox')[0];
  try {
    expect(amount).toBeDisabled();
  } finally {
    confirm({ status: 1 });
  }
  expect(await screen.findByText(success)).toBeInTheDocument();
  await waitFor(() => expect(amount).toBeEnabled());
  expect(second).not.toHaveBeenCalled();
});

test.each(actions)('%s ignores a second click while the initial network check is pending', async (_name, setup, button, success) => {
  const send = show({ ...setup, waitError: spedUp(1) });
  let finishCheck;
  const checking = new Promise(resolve => { finishCheck = resolve; });
  const { provider } = useWallet.mock.results[0].value;
  provider.getNetwork = () => checking;

  const submit = await press(button);
  fireEvent.click(submit);
  finishCheck({ chainId: 8453 });
  expect(await screen.findByText(success)).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
});

test.each(actions)('%s unlocks after rejection and sends again only on explicit retry', async (_name, setup, button, success) => {
  const send = show({ ...setup, waitError: spedUp(1) });
  send.mockRejectedValueOnce(Object.assign(new Error('User denied request'), { code: 4001 }));
  await press(button);
  expect((await screen.findAllByText(/You rejected the request in your wallet/)).length).toBeGreaterThan(0);
  expect(screen.queryByText(success)).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: button }));
  expect(await screen.findByText(success)).toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(2);
});

test.each(actions)('%s aborts on a chain change during simulation', async (_name, setup, button) => {
  const send = show(setup);
  const { xenContract, xburnMinterContract } = useWallet.mock.results[0].value;
  const contract = button === 'APPROVE XEN' ? xenContract : xburnMinterContract;
  const switchChain = async () => {
    contract.provider.getNetwork = async () => ({ chainId: 1 });
    return true;
  };
  contract.callStatic = { approve: switchChain, burnXEN: switchChain, burnXburn: switchChain };
  await press(button);
  expect((await screen.findAllByText(/wallet is on a different network/)).length).toBeGreaterThan(0);
  expect(send).not.toHaveBeenCalled();
});

test('the amount and term previewed are the same ones simulated and sent', async () => {
  const send = show({ tab: 'burnXEN', approved: true, waitError: spedUp(1) });
  const { xburnMinterContract } = useWallet.mock.results[0].value;
  const simulate = jest.spyOn(xburnMinterContract.callStatic, 'burnXEN');
  fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '5000000' } });
  fireEvent.change(screen.getByPlaceholderText('0 days'), { target: { value: '3650' } });
  expect(await screen.findByText('8.7000 XBURN')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'BURN XEN NOW' }));
  expect(await screen.findByText(/XEN burned successfully/)).toBeInTheDocument();
  expect(simulate).toHaveBeenCalledWith(wei('5000000'), 3650, expect.any(Object));
  expect(send).toHaveBeenCalledWith(wei('5000000'), 3650, expect.any(Object));
});

test.each(actions)('%s succeeds when the wallet speeds the transaction up', async (_name, setup, button, success, failure) => {
  const send = show({ ...setup, waitError: spedUp(1) });
  await press(button);
  expect(await screen.findByText(success)).toBeInTheDocument();
  expect(screen.queryByText(failure)).not.toBeInTheDocument();
  expect(send).toHaveBeenCalledTimes(1);
});

test.each(actions)('%s fails when the sped-up transaction reverts', async (_name, setup, button, success, failure) => {
  show({ ...setup, waitError: spedUp(0) });
  await press(button);
  expect((await screen.findAllByText(failure)).length).toBeGreaterThan(0);
  expect(screen.queryByText(success)).not.toBeInTheDocument();
});

test.each(actions)('%s is not called a failure when its result cannot be read', async (_name, setup, button, success) => {
  show({ ...setup, waitError: new Error('RPC down') });
  await press(button);
  expect((await screen.findAllByText(/was sent, but its result could not be confirmed/)).length).toBeGreaterThan(0);
  expect(screen.queryByText(success)).not.toBeInTheDocument();
  expect(screen.queryByText(/failed|^Error/)).not.toBeInTheDocument();
});

test.each(actions)('%s sends nothing after an account switch in the wallet', async (_name, setup, button) => {
  const send = show({ ...setup, waitError: spedUp(1), signerAccount: '0x0000000000000000000000000000000000000001' });
  await press(button);
  expect((await screen.findAllByText(/using a different account/)).length).toBeGreaterThan(0);
  expect(send).not.toHaveBeenCalled();
});

test('XEN approval uses the exact input down to the last atom', async () => {
  const send = show({ tab: 'burnXEN', waitError: spedUp(1) });
  await press('APPROVE XEN', '5.000000000000000001');
  await waitFor(() => expect(send).toHaveBeenCalledWith(getAddresses(8453).XENBURNER_ADDRESS, wei('5.000000000000000001')));
});

test('XBURN has no approval and requires a successful simulation', async () => {
  const send = show({ tab: 'burnXBURN' });
  useWallet.mock.results[0].value.xburnMinterContract.callStatic.burnXburn = async () => { throw new Error('offline'); };
  expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument();
  await press(/^BURN XBURN/);
  expect(await screen.findByText(/Could not simulate/)).toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
});

test('XEN approval rechecks the signer after simulation', async () => {
  const send = show({ tab: 'burnXEN' });
  const { xenContract } = useWallet.mock.results[0].value;
  xenContract.callStatic.approve = async () => {
    xenContract.signer.getAddress = async () => ethers.constants.AddressZero;
    return true;
  };
  await press('APPROVE XEN');
  expect((await screen.findAllByText(/using a different account/)).length).toBeGreaterThan(0);
  expect(send).not.toHaveBeenCalled();
});
