const REVERT_MESSAGES = {
  ERC20InsufficientAllowance: 'the approved amount is too low',
  ERC20InsufficientBalance: 'your token balance is too low',
  NotTokenOwner: 'this NFT is not owned by the connected account',
  PendingXenTooLow: 'the Swap & Burn threshold has not been reached',
  TokenNotClaimable: 'this NFT can’t be claimed yet',
};

const sameAddress = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

/** Whether two { chainId, account, contract } records describe the same wallet state. */
export const isSameWallet = (a, b) =>
  Boolean(a && b) && a.chainId === b.chainId && sameAddress(a.account, b.account) && sameAddress(a.contract, b.contract);

// Asks the wallet itself, as the page may not have caught up with a switch yet
const assertWallet = async (contract, chainId, account) => {
  const network = await contract.provider.getNetwork();
  if (network.chainId !== chainId) {
    throw new Error('Your wallet is on a different network. Switch network and try again.');
  }
  if (!sameAddress(await contract.signer.getAddress(), account)) {
    throw new Error('Your wallet is using a different account. Nothing was sent.');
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
 * account, and that a read-only simulation doesn't revert, so users don't pay gas for a known failure.
 * The simulation uses its own copy of the inputs: args and overrides are sent as given.
 */
export const sendChecked = async ({ contract, method, args, overrides, chainId, account, requireSimulation = false, beforeSend }) => {
  await assertWallet(contract, chainId, account);

  let result;
  try {
    result = await contract.callStatic[method](...args, overrides?.gasLimit ? { gasLimit: overrides.gasLimit } : {});
  } catch (error) {
    const reason = getRevertReason(error);
    if (reason) throw new Error(`Nothing was sent, because this transaction would fail: ${reason}.`);
    if (requireSimulation) throw new Error("Could not simulate this transaction. Nothing was sent.");
    console.warn(`Could not simulate ${method}; continuing without it:`, error);
  }

  if (result === false) throw new Error("The contract declined the request. Nothing was sent.");
  if (beforeSend) await beforeSend();
  await assertWallet(contract, chainId, account);
  return overrides ? contract[method](...args, overrides) : contract[method](...args);
};

/**
 * Waits for a sent transaction and returns its receipt only if it took effect.
 * ethers also throws when a wallet replaces the transaction, even if the replacement is the
 * same transaction at a higher fee ("speed up") and succeeded.
 */
export const waitForSuccess = async (tx) => {
  try {
    return await tx.wait();
  } catch (error) {
    if (error?.code === 'CALL_EXCEPTION') throw new Error('The transaction failed on the network.');
    if (error?.code !== 'TRANSACTION_REPLACED') throw Object.assign(error, { transactionHash: tx.hash });

    const { reason, cancelled, receipt } = error;
    if (reason === 'repriced' && !cancelled) {
      if (receipt?.status === 1) return receipt;
      throw new Error('The transaction was resubmitted with a new fee, but failed on the network.');
    }
    if (reason === 'cancelled') throw new Error('The transaction was cancelled in your wallet.');
    throw new Error('The transaction was replaced by a different one from your wallet. Check your wallet activity before trying again.');
  }
};

/** Notification text for a transaction that did not succeed, or whose result is not known. */
export const describeTxFailure = (prefix, error) => {
  if (error?.code === 4001 || error?.code === 'ACTION_REJECTED') return `${prefix} You rejected the request in your wallet.`;
  // Already sent, but the result could not be read. It may still succeed, so don't call it a failure.
  if (error?.transactionHash) {
    return 'Your transaction was sent, but its result could not be confirmed. Check your wallet activity before trying again.';
  }
  return `${prefix} ${error?.reason || error?.message || 'Unknown error'}`;
};
