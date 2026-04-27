import React, { useState, useEffect, useCallback } from 'react';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { Dashboard } from './pages/Dashboard';
import { DevicesPage } from './pages/Devices';
import { SessionsPage } from './pages/Sessions';
import { TransfersPage } from './pages/Transfers';
import { SharedFilesPage } from './pages/SharedFiles';
import { SettingsPage } from './pages/Settings';
// import { QRModal } from './components/QRModal';
import { Toast } from './components/Toast';
import { ipc } from './lib/ipc';
import type { Transfer, AppNotification } from '../shared/types';

export type PageId = 'dashboard' | 'devices' | 'sessions' | 'transfers' | 'shared' | 'settings';

export interface ToastItem { id: string; message: string; type: 'success' | 'danger' | 'warning' | 'info'; }

const PAGE_TITLES: Record<PageId, string> = {
  dashboard: 'Dashboard',
  devices: 'Devices',
  sessions: 'Sessions',
  transfers: 'Transfers',
  shared: 'Shared Folders',
  settings: 'Settings',
};

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [showQR, setShowQR] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeTransfers, setActiveTransfers] = useState(0);
  const [activeSessions, setActiveSessions] = useState(0);

  const addToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  // Wire real-time events from main process
  useEffect(() => {
    const removeDeviceConnected = ipc.on.deviceConnected((data: any) => {
      addToast(`${data.device?.name ?? 'Device'} connected`, 'success');
      setActiveSessions((n) => n + 1);
    });

    const removeDeviceDisconnected = ipc.on.deviceDisconnected((data: any) => {
      addToast(`${data.device?.name ?? 'Device'} disconnected`, 'info');
      setActiveSessions((n) => Math.max(0, n - 1));
    });

    const removeTransferProgress = ipc.on.transferProgress((data: any) => {
      if (data.status === 'running') setActiveTransfers((n) => Math.max(n, 1));
      if (data.progressPercent >= 100) setActiveTransfers((n) => Math.max(0, n - 1));
    });

    const removeNotification = ipc.on.notification((n: any) => {
      const notification = n as AppNotification;
      const type: ToastItem['type'] =
        notification.type === 'transfer_failed' || notification.type === 'session_expired'
          ? 'danger'
          : notification.type === 'transfer_completed' || notification.type === 'device_connected'
          ? 'success'
          : 'info';
      addToast(notification.body, type);
    });

    // Tray → open pair dialog
    const removeOpenPair = ipc.on.openPair(() => setShowQR(true));

    return () => {
      removeDeviceConnected();
      removeDeviceDisconnected();
      removeTransferProgress();
      removeNotification();
      removeOpenPair();
    };
  }, [addToast]);

  // Load initial counts
  useEffect(() => {
    ipc.sessions.list().then((sessions: any[]) => {
      setActiveSessions(sessions.filter((s) => s.status === 'active').length);
    }).catch(() => {});

    ipc.transfers.list().then((transfers: Transfer[]) => {
      setActiveTransfers(transfers.filter((t) => t.status === 'running').length);
    }).catch(() => {});
  }, []);

  const renderPage = () => {
    const props = { addToast };
    switch (page) {
      case 'dashboard': return <Dashboard {...props} onNavigate={setPage} />;
      case 'devices': return <DevicesPage {...props} />;
      case 'sessions': return <SessionsPage {...props} />;
      case 'transfers': return <TransfersPage {...props} />;
      case 'shared': return <SharedFilesPage {...props} />;
      case 'settings': return <SettingsPage {...props} />;
    }
  };

  return (
    <div className="app-shell">
      <Sidebar
        currentPage={page}
        onNavigate={setPage}
        activeSessions={activeSessions}
        activeTransfers={activeTransfers}
      />
      <main className="main">
        <Topbar
          title={PAGE_TITLES[page]}
          onPairDevice={() => setShowQR(true)}
        />
        <div className="page-content">
          {renderPage()}
        </div>
      </main>

      {showQR && <QRModal onClose={() => setShowQR(false)} addToast={addToast} />}

      <Toast toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}
