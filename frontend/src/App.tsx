import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { TransferProvider } from '@/context/TransferContext';
import { AudioPlayerProvider } from '@/context/AudioPlayerContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { AuthPage } from '@/pages/AuthPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { DrivePage } from '@/pages/DrivePage';
import { PhotosPage } from '@/pages/PhotosPage';
import { AlbumsPage } from '@/pages/AlbumsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { SharedLinksPage } from '@/pages/SharedLinksPage';
import { PublicSharePage } from '@/pages/PublicSharePage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function AuthenticatedRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Iniciando TeleCloud...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <TransferProvider>
      <AudioPlayerProvider>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="drive" element={<DrivePage mode="drive" />} />
            <Route path="drive/:folderId" element={<DrivePage mode="drive" />} />
            <Route path="photos" element={<PhotosPage mediaType="photo" />} />
            <Route path="videos" element={<PhotosPage mediaType="video" />} />
            <Route path="audio" element={<DrivePage mode="audio" />} />
            <Route path="albums" element={<AlbumsPage />} />
            <Route path="albums/:albumId" element={<AlbumsPage />} />
            <Route path="documents" element={<DrivePage mode="documents" />} />
            <Route path="tags/:tagId" element={<DrivePage mode="tag" />} />
            <Route path="recent" element={<DrivePage mode="recent" />} />
            <Route path="favorites" element={<DrivePage mode="favorites" />} />
            <Route path="shared" element={<SharedLinksPage />} />
            <Route path="trash" element={<DrivePage mode="trash" />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AudioPlayerProvider>
    </TransferProvider>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/s/:token" element={<PublicSharePage />} />
            <Route path="*" element={<AuthenticatedRoutes />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
