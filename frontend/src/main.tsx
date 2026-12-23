import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { I18nProvider } from './i18n';
import { ThemeProvider } from './theme/ThemeProvider';
import { AuthProvider } from './features/auth/AuthProvider';
import { ReauthProvider } from './features/auth/ReauthProvider';
import { ToastProvider } from './components/ui/Toast';
import { ContextMenuProvider } from './components/ui/ContextMenu';
import { ReportProvider } from './features/moderation/ReportProvider';
import './styles/globals.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <AuthProvider>
              <ReauthProvider>
              <ToastProvider>
                <ReportProvider>
                  <ContextMenuProvider>
                    <App />
                  </ContextMenuProvider>
                </ReportProvider>
              </ToastProvider>
              </ReauthProvider>
            </AuthProvider>
          </BrowserRouter>
        </QueryClientProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
