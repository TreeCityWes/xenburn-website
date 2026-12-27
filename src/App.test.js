import { fireEvent, render, screen } from '@testing-library/react';
import { Toaster } from 'react-hot-toast';
import App from './App';
import { WalletProvider } from './context/WalletContext';
import { GlobalDataProvider } from './context/GlobalDataContext';

jest.mock('./components/FireParticles', () => () => null);

test('renders without a wallet, makes no reward promise, and says a wallet is needed', async () => {
  localStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
  render(
    <WalletProvider>
      <GlobalDataProvider>
        <Toaster />
        <App />
      </GlobalDataProvider>
    </WalletProvider>
  );

  expect(screen.getByText('Estimate unavailable')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Connect Wallet' }));
  expect(await screen.findByText(/please install a wallet/i)).toBeInTheDocument();
});
