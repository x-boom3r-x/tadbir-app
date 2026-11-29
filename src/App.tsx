import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useMe } from './lib/hooks';
import { Loading, ToastHost, ConfirmHost } from './components/ui';
import AppShell from './components/AppShell';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Tasks from './pages/Tasks';
import Employees from './pages/Employees';
import Clients from './pages/Clients';
import Suppliers from './pages/Suppliers';
import Products from './pages/Products';
import Orders from './pages/Orders';
import Quotes from './pages/Quotes';
import Deliveries from './pages/Deliveries';
import DriverSpace from './pages/DriverSpace';
import RoutesPage from './pages/RoutesPage';
import NotificationsPage from './pages/NotificationsPage';
import SettingsPage from './pages/SettingsPage';
import SyncPage from './pages/SyncPage';
import SearchPage from './pages/SearchPage';
import OrderPrint from './pages/OrderPrint';
import Invitation from './pages/Invitation';

export default function App() {
  const { data, isLoading, isError } = useMe();
  const location = useLocation();

  // Page publique d'invitation : accessible sans session.
  if (location.pathname.startsWith('/invitation/')) {
    return (
      <>
        <Routes>
          <Route path="/invitation/:token" element={<Invitation />} />
        </Routes>
        <ToastHost />
      </>
    );
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <Loading label="Ouverture de Tadbir…" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <>
        <Login />
        <ToastHost />
      </>
    );
  }

  return (
    <>
      <Routes>
        <Route path="/commandes/:id/imprimer" element={<OrderPrint />} />
        <Route element={<AppShell />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/taches" element={<Tasks />} />
          <Route path="/personnel" element={<Employees />} />
          <Route path="/clients" element={<Clients />} />
          <Route path="/fournisseurs" element={<Suppliers />} />
          <Route path="/produits" element={<Products />} />
          <Route path="/commandes" element={<Orders />} />
          <Route path="/devis" element={<Quotes />} />
          <Route path="/livraisons" element={<Deliveries />} />
          <Route path="/livraisons/chauffeur" element={<DriverSpace />} />
          <Route path="/tournees" element={<RoutesPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/synchronisation" element={<SyncPage />} />
          <Route path="/parametres" element={<SettingsPage />} />
          <Route path="/recherche" element={<SearchPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <ToastHost />
      <ConfirmHost />
    </>
  );
}
