import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { LandingPage } from '@/features/landing/LandingPage';
import { NotFoundPage } from '@/features/NotFoundPage';

// The auth screens carry the form stack (react-hook-form and zod, ~92 kB raw), which the
// landing page and the feed never use, so they load on demand like every other screen.
const LoginPage = lazy(() => import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('@/features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const VerifyEmailPage = lazy(() =>
  import('@/features/auth/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);

// Every screen after sign-in is its own chunk: the first paint carries the shell and the
// landing page, not the feed, the editor, the dashboard and every settings form.
const HomePage = lazy(() => import('@/features/home/HomePage').then((m) => ({ default: m.HomePage })));
const DiscoverPage = lazy(() => import('@/features/people/DiscoverPage').then((m) => ({ default: m.DiscoverPage })));
const FriendsPage = lazy(() => import('@/features/friends/FriendsPage').then((m) => ({ default: m.FriendsPage })));
const NotificationsPage = lazy(() =>
  import('@/features/notifications/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const MessagesPage = lazy(() => import('@/features/messages/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const ReelsPage = lazy(() => import('@/features/reels/ReelsPage').then((m) => ({ default: m.ReelsPage })));
const SearchPage = lazy(() => import('@/features/search/SearchPage').then((m) => ({ default: m.SearchPage })));
const GroupsPage = lazy(() => import('@/features/groups/GroupsPage').then((m) => ({ default: m.GroupsPage })));
const GroupDetailPage = lazy(() =>
  import('@/features/groups/GroupsPage').then((m) => ({ default: m.GroupDetailPage })),
);
const JoinGroupPage = lazy(() => import('@/features/groups/JoinGroupPage').then((m) => ({ default: m.JoinGroupPage })));
const PagesPage = lazy(() => import('@/features/pages/PagesPage').then((m) => ({ default: m.PagesPage })));
const PageDetailPage = lazy(() => import('@/features/pages/PagesPage').then((m) => ({ default: m.PageDetailPage })));
const ModerationPage = lazy(() =>
  import('@/features/moderation/ModerationPage').then((m) => ({ default: m.ModerationPage })),
);
const ProfilePage = lazy(() => import('@/features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const SettingsLayout = lazy(() =>
  import('@/features/settings/SettingsLayout').then((m) => ({ default: m.SettingsLayout })),
);
const ProfileSettingsPage = lazy(() =>
  import('@/features/settings/ProfileSettingsPage').then((m) => ({ default: m.ProfileSettingsPage })),
);
const AccountSettingsPage = lazy(() =>
  import('@/features/settings/AccountSettingsPage').then((m) => ({ default: m.AccountSettingsPage })),
);
const AppearanceSettingsPage = lazy(() =>
  import('@/features/settings/AppearanceSettingsPage').then((m) => ({ default: m.AppearanceSettingsPage })),
);
const AdminPage = lazy(() => import('@/features/admin/AdminPage').then((m) => ({ default: m.AdminPage })));

export function App() {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-[60vh] place-items-center text-sm text-muted" role="status">
          Loading…
        </div>
      }
    >
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />

      <Route
        path="/home"
        element={
          <ProtectedRoute>
            <AppShell>
              <HomePage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/discover"
        element={
          <ProtectedRoute>
            <AppShell>
              <DiscoverPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/messages"
        element={
          <ProtectedRoute>
            <AppShell>
              <MessagesPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/search"
        element={
          <ProtectedRoute>
            <AppShell>
              <SearchPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/groups"
        element={
          <ProtectedRoute>
            <AppShell>
              <GroupsPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/join/:token"
        element={
          <ProtectedRoute>
            <AppShell>
              <JoinGroupPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/groups/:slug"
        element={
          <ProtectedRoute>
            <AppShell>
              <GroupDetailPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/moderation"
        element={
          <ProtectedRoute>
            <AppShell>
              <ModerationPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/pages"
        element={
          <ProtectedRoute>
            <AppShell>
              <PagesPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/pages/:slug"
        element={
          <ProtectedRoute>
            <AppShell>
              <PageDetailPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/reels"
        element={
          <ProtectedRoute>
            <AppShell>
              <ReelsPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <AppShell>
              <NotificationsPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/friends"
        element={
          <ProtectedRoute>
            <AppShell>
              <FriendsPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route
        path="/u/:username"
        element={
          <AppShell>
            <ProfilePage />
          </AppShell>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedRoute>
            <AppShell>
              <SettingsLayout />
            </AppShell>
          </ProtectedRoute>
        }
      >
        <Route index element={<ProfileSettingsPage />} />
        <Route path="account" element={<AccountSettingsPage />} />
        <Route path="appearance" element={<AppearanceSettingsPage />} />
      </Route>
      <Route
        path="/admin"
        element={
          <ProtectedRoute adminOnly>
            <AppShell>
              <AdminPage />
            </AppShell>
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </Suspense>
  );
}
