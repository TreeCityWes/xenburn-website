import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
