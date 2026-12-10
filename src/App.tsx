import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, homePathFor, useAuth } from './context/AuthContext';
import { Navbar } from './components/layout/Navbar';
import { AuthPage } from './pages/Auth';
import { CreateWorkOrder } from './pages/CreateWorkOrder';
import { Marketplace } from './pages/Marketplace';
import { MyBids } from './pages/MyBids';
import { ProducerDashboard } from './pages/ProducerDashboard';
import { ProducerOrderDetail } from './pages/ProducerOrderDetail';
import type { UserRole } from '@/shared/types';

const Spinner = () => (
  <div className="min-h-screen flex items-center justify-center bg-neutral-50">
    <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
  </div>
);

/** UI routing only: the server enforces every permission independently. */
const ProtectedRoute = ({ children, role }: { children: React.ReactNode; role?: UserRole }) => {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) return <Navigate to={homePathFor(user)} replace />;
  return <>{children}</>;
};

const HomeRedirect = () => {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  return <Navigate to={user ? homePathFor(user) : '/login'} replace />;
};

const AppContent = () => {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 font-sans selection:bg-emerald-100">
      <Toaster position="top-right" toastOptions={{ className: 'text-sm font-medium rounded-lg' }} />
      {user && <Navbar />}

      <main>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
          <Route path="/signup" element={<AuthPage />} />
          <Route
            path="/producer"
            element={
              <ProtectedRoute role="producer">
                <ProducerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/producer/orders/new"
            element={
              <ProtectedRoute role="producer">
                <CreateWorkOrder />
              </ProtectedRoute>
            }
          />
          <Route
            path="/producer/orders/:id"
            element={
              <ProtectedRoute role="producer">
                <ProducerOrderDetail />
              </ProtectedRoute>
            }
          />
          <Route
            path="/marketplace"
            element={
              <ProtectedRoute role="bidder">
                <Marketplace />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-bids"
            element={
              <ProtectedRoute role="bidder">
                <MyBids />
              </ProtectedRoute>
            }
          />
          {/* Old prototype path */}
          <Route path="/customer-dashboard" element={<Navigate to="/producer" replace />} />
          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </main>
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppContent />
      </BrowserRouter>
    </AuthProvider>
  );
}
