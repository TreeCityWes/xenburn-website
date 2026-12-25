import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import { NFTPanel } from './NFTPanel';
import { useGlobalData } from '../context/GlobalDataContext';
import { useWallet } from '../context/WalletContext';

jest.mock('../context/GlobalDataContext', () => ({ useGlobalData: jest.fn() }));
jest.mock('../context/WalletContext', () => ({ useWallet: jest.fn() }));

const art = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;
const tokenURI = `data:application/json;base64,${btoa(JSON.stringify({ image: art }))}`;

const loadedFor = { chainId: 8453, account: '0x1', contract: '0x2' };

const show = ({ matured }) => {
  const actions = {
    claimNFT: jest.fn().mockRejectedValue({ code: 'ACTION_REJECTED' }),
    emergencyEndNFT: jest.fn().mockResolvedValue(true),
  };
  const nft = {
    tokenId: '7',
    allTokenIds: ['7'],
    loadedFor,
    details: {
      xenAmount: '5000000000000000000000000',
      termDays: '365',
      maturityTs: String(Math.floor(Date.now() / 1000) + (matured ? -60 : 86400)),
      ampSnapshot: '1784',
      claimed: false,
      baseMint: '5000000000000000000',
      rewardAmount: '5370000000000000000',
    },
  };
  useWallet.mockReturnValue({ account: '0x1', selectedChainId: 8453, nftContract: { address: '0x2', tokenURI: async () => tokenURI } });
  const data = { nfts: [nft], loadNFTs: () => {}, loadNFTById: async () => null, currentPage: 1, totalPages: 1, ...actions };
  useGlobalData.mockReturnValue(data);
  render(<><Toaster /><NFTPanel /></>);
  return actions;
};

beforeEach(() => {
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  ['log', 'error'].forEach((level) => jest.spyOn(console, level).mockImplementation(() => {}));
});

test('NFT art is shown as an image', async () => {
  show({ matured: true });
  expect(await screen.findByAltText('NFT #7')).toHaveAttribute('src', art);
});

test('a claim that does not go through tells the user', async () => {
  show({ matured: true });
  fireEvent.click(screen.getByRole('button', { name: 'Claim Rewards' }));
  expect(await screen.findByText(/claim failed\. you rejected the request/i)).toBeInTheDocument();
});

test('ending early needs confirmation and says what is lost', async () => {
  const { emergencyEndNFT } = show({ matured: false });
  const open = () => fireEvent.click(screen.getByRole('button', { name: /emergency end/i }));

  open();
  expect(screen.getByRole('dialog')).toHaveTextContent('receive 5 XBURN now');
  expect(screen.getByRole('dialog')).toHaveTextContent('give up the 0.37 XBURN term bonus');
  fireEvent.click(screen.getByRole('button', { name: 'Keep NFT' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(emergencyEndNFT).not.toHaveBeenCalled();

  open();
  fireEvent.click(screen.getByRole('button', { name: 'End early' }));
  await waitFor(() => expect(emergencyEndNFT).toHaveBeenCalledWith('7', loadedFor));
});
