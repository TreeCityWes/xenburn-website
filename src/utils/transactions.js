const REVERT_MESSAGES = {
  ERC20InsufficientAllowance: 'the approved amount is too low',
  ERC20InsufficientBalance: 'your token balance is too low',
  NotTokenOwner: 'this NFT is not owned by the connected account',
  PendingXenTooLow: 'the Swap & Burn threshold has not been reached',
  TokenNotClaimable: 'this NFT can’t be claimed yet',
};

const assertChain = async (contract, chainId) => {
  const network = await contract.provider.getNetwork();
  if (network.chainId !== chainId) {
    throw new Error('Your wallet is on a different network. Switch network and try again.');
  }
};

/**
 * Returns why a simulated call failed, or null when the simulation itself could not run
 * (for example an RPC error), which says nothing about the transaction.
 */
const getRevertReason = (error) => {
  if (error?.errorName) return REVERT_MESSAGES[error.errorName] || error.reason || error.errorName;
  if (error?.reason && error.code === 'CALL_EXCEPTION' && !/missing revert data/i.test(error.reason)) return error.reason;
  if (error?.data && error.data !== '0x' && error.code === 'CALL_EXCEPTION') return 'the contract rejected it';
  // ethers wraps every other failed call; the wallet's own message is one or more levels down
  for (let inner = error?.error; inner; inner = inner.error) {
    const messages = [inner.message, inner.data?.message].filter((m) => typeof m === 'string');
    if (messages.some((m) => /revert|out of gas/i.test(m))) return 'the contract rejected it';
  }
  return null;
};

/**
 * Sends a contract transaction after checking that the wallet is on the expected chain and
 * that a read-only simulation doesn't revert, so users don't pay gas for a known failure.
 * The simulation uses its own copy of the inputs: args and overrides are sent as given.
 */
export const sendChecked = async ({ contract, method, args, overrides, chainId }) => {
  await assertChain(contract, chainId);

  try {
    await contract.callStatic[method](...args, overrides?.gasLimit ? { gasLimit: overrides.gasLimit } : {});
  } catch (error) {
    const reason = getRevertReason(error);
    if (reason) throw new Error(`Nothing was sent, because this transaction would fail: ${reason}.`);
    console.warn(`Could not simulate ${method}; continuing without it:`, error);
  }

  await assertChain(contract, chainId);
  return overrides ? contract[method](...args, overrides) : contract[method](...args);
};

/** Short explanation of a failed transaction for a notification. */
export const describeTxError = (error) => {
  if (error?.code === 4001 || error?.code === 'ACTION_REJECTED') return 'You rejected the request in your wallet.';
  return error?.reason || error?.message || 'Unknown error';
};
