import { describeTxFailure, sendChecked, waitForSuccess } from './transactions';

const ACCOUNT = '0x000000000000000000000000000000000000dEaD';

const setup = ({ chain = 8453, account = ACCOUNT, simulate = async () => {} } = {}) => {
  const chains = [].concat(chain);
  const accounts = [].concat(account);
  const contract = {
    signer: { getAddress: async () => (accounts.length > 1 ? accounts.shift() : accounts[0]) },
    provider: { getNetwork: async () => ({ chainId: chains.length > 1 ? chains.shift() : chains[0] }) },
    callStatic: { burnXEN: jest.fn(simulate) },
    burnXEN: jest.fn(async () => 'tx'),
  };
  const request = {
    contract,
    method: 'burnXEN',
    args: Object.freeze(['5000000', 3650]),
    overrides: Object.freeze({ gasLimit: 1000000, gasPrice: '123' }),
    chainId: 8453,
    account: ACCOUNT.toLowerCase(),
  };
  return { contract, request };
};

// The two shapes ethers 5 gives a failed simulation
const customError = Object.assign(new Error('call revert exception'), { code: 'CALL_EXCEPTION', errorName: 'PendingXenTooLow' });
const wrapped = (message) =>
  Object.assign(new Error('missing revert data in call exception; Transaction reverted without a reason string'), {
    code: 'CALL_EXCEPTION',
    reason: 'missing revert data in call exception; Transaction reverted without a reason string',
    data: '0x',
    error: new Error(message),
  });

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

test('sends exactly the arguments and overrides it was given', async () => {
  const { contract, request } = setup();
  await expect(sendChecked(request)).resolves.toBe('tx');
  expect(contract.burnXEN).toHaveBeenCalledTimes(1);
  expect(contract.burnXEN.mock.calls[0]).toEqual(['5000000', 3650, { gasLimit: 1000000, gasPrice: '123' }]);
  expect(contract.burnXEN.mock.calls[0][2]).toBe(request.overrides);
});

test('adds no overrides when none were given', async () => {
  const { contract, request } = setup();
  await sendChecked({ ...request, overrides: undefined });
  expect(contract.burnXEN.mock.calls[0]).toEqual(['5000000', 3650]);
});

test.each([
  ['a contract error', customError, /threshold has not been reached/],
  ['a revert reported by the wallet', wrapped('execution reverted'), /would fail/],
  ['running out of gas', wrapped('out of gas'), /would fail/],
])('sends nothing after %s', async (_name, error, message) => {
  const { contract, request } = setup({ simulate: async () => { throw error; } });
  await expect(sendChecked(request)).rejects.toThrow(message);
  expect(contract.burnXEN).not.toHaveBeenCalled();
});

test('an RPC failure during simulation does not stop the user', async () => {
  const { contract, request } = setup({ simulate: async () => { throw wrapped('rate limited'); } });
  await expect(sendChecked(request)).resolves.toBe('tx');
  expect(contract.burnXEN).toHaveBeenCalledTimes(1);
});

test.each([
  ['before', 369],
  ['during', [8453, 369]],
])('sends nothing when the wallet is on another network %s the simulation', async (_name, chain) => {
  const { contract, request } = setup({ chain });
  await expect(sendChecked(request)).rejects.toThrow(/different network/);
  expect(contract.burnXEN).not.toHaveBeenCalled();
});

test.each([
  ['before', '0x0000000000000000000000000000000000000001'],
  ['during', [ACCOUNT, '0x0000000000000000000000000000000000000001']],
])('sends nothing when the wallet is on another account %s the simulation', async (_name, account) => {
  const { contract, request } = setup({ account });
  await expect(sendChecked(request)).rejects.toThrow(/different account/);
  expect(contract.burnXEN).not.toHaveBeenCalled();
});

const waiting = (error) => ({ hash: '0xabc', wait: async () => { throw error; } });
const replaced = (fields) => waiting(Object.assign(new Error('transaction was replaced'), { code: 'TRANSACTION_REPLACED', ...fields }));

test('returns the receipt, also when the wallet sped the transaction up', async () => {
  const receipt = { status: 1 };
  await expect(waitForSuccess({ wait: async () => receipt })).resolves.toBe(receipt);
  await expect(waitForSuccess(replaced({ reason: 'repriced', cancelled: false, receipt }))).resolves.toBe(receipt);
});

test.each([
  ['sped up but reverted', { reason: 'repriced', cancelled: false, receipt: { status: 0 } }, /failed on the network/],
  ['cancelled', { reason: 'cancelled', cancelled: true, receipt: { status: 1 } }, /cancelled in your wallet/],
  ['replaced by another one', { reason: 'replaced', cancelled: true, receipt: { status: 1 } }, /replaced by a different one/],
  ['repriced but marked cancelled', { reason: 'repriced', cancelled: true, receipt: { status: 1 } }, /replaced by a different one/],
])('is not a success when the transaction was %s', async (_name, fields, message) => {
  await expect(waitForSuccess(replaced(fields))).rejects.toThrow(message);
});

test('a reverted transaction is a failure, but an unreadable result is not called one', async () => {
  const outcome = (tx) => waitForSuccess(tx).catch((error) => describeTxFailure('Burn failed:', error));
  const reverted = Object.assign(new Error('transaction failed'), { code: 'CALL_EXCEPTION', transactionHash: '0xabc' });
  expect(await outcome(waiting(reverted))).toBe('Burn failed: The transaction failed on the network.');
  expect(await outcome(waiting(new Error('RPC down')))).toMatch(/^Your transaction was sent, but its result could not be confirmed/);
});

test('explains a rejected request', () => {
  expect(describeTxFailure('Failed.', { code: 4001 })).toBe('Failed. You rejected the request in your wallet.');
  expect(describeTxFailure('Failed.', { code: 'ACTION_REJECTED' })).toBe('Failed. You rejected the request in your wallet.');
  expect(describeTxFailure('Failed.', new Error('boom'))).toBe('Failed. boom');
});
