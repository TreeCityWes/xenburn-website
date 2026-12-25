import { describeTxError, sendChecked } from './transactions';

const setup = ({ chain = 8453, simulate = async () => {} } = {}) => {
  const chains = [].concat(chain);
  const contract = {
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

test('explains a rejected request', () => {
  expect(describeTxError({ code: 4001 })).toMatch(/rejected/);
  expect(describeTxError({ code: 'ACTION_REJECTED' })).toMatch(/rejected/);
  expect(describeTxError(new Error('boom'))).toBe('boom');
});
