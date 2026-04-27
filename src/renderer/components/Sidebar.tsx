import React from 'react';
import type { PageId } from '../App';

interface Props {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  activeSessions: number;
  activeTransfers: number;
}

interface NavItem { id: PageId; label: string; icon: React.ReactNode; count?: number; }

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 16 16">
      <path d={d} />
    </svg>
  );
}

export function Sidebar({ currentPage, onNavigate, activeSessions, activeTransfers }: Props) {
  const topItems: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <svg viewBox="0 0 16 16"><rect x="1" y="1" width="6" height="6" rx="1"/><rect x="9" y="1" width="6" height="6" rx="1"/><rect x="1" y="9" width="6" height="6" rx="1"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>,
    },
    {
      id: 'devices',
      label: 'Devices',
      icon: <svg viewBox="0 0 16 16"><rect x="1" y="3" width="10" height="8" rx="1"/><path d="M11 7h4"/><circle cx="13" cy="7" r="1.5"/><path d="M4 11v2M7 11v2"/></svg>,
      count: activeSessions > 0 ? activeSessions : undefined,
    },
  ];

  const transferItems: NavItem[] = [
    {
      id: 'sessions',
      label: 'Sessions',
      icon: <svg viewBox="0 0 16 16"><path d="M2 4h12M2 8h8M2 12h10"/><circle cx="13" cy="8" r="2"/></svg>,
      count: activeSessions > 0 ? activeSessions : undefined,
    },
    {
      id: 'transfers',
      label: 'Transfers',
      icon: <svg viewBox="0 0 16 16"><path d="M2 5h12M2 11h12M5 2l-3 3 3 3M11 8l3 3-3 3"/></svg>,
      count: activeTransfers > 0 ? activeTransfers : undefined,
    },
  ];

  const fileItems: NavItem[] = [
    {
      id: 'shared',
      label: 'Shared Folders',
      icon: <svg viewBox="0 0 16 16"><path d="M2 4a1 1 0 011-1h3l2 2h5a1 1 0 011 1v6a1 1 0 01-1 1H3a1 1 0 01-1-1V4z"/></svg>,
    },
  ];

  const systemItems: NavItem[] = [
    {
      id: 'settings',
      label: 'Settings',
      icon: <svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.5"/><path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M3.5 12.5l1.1-1.1M11.4 4.6l1.1-1.1"/></svg>,
    },
  ];

  const renderItem = (item: NavItem) => (
    <div
      key={item.id}
      className={`nav-item${currentPage === item.id ? ' active' : ''}`}
      onClick={() => onNavigate(item.id)}
    >
      {item.icon}
      {item.label}
      {item.count !== undefined && (
        <span className="nav-count">{item.count}</span>
      )}
    </div>
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-icon">
          <svg viewBox="0 0 13 13"><path d="M2 6.5h9M7 3l4 3.5L7 10"/></svg>
        </div>
        SyncLink
      </div>

      <nav className="sidebar-nav">
        <div className="nav-group-label">Overview</div>
        {topItems.map(renderItem)}

        <div className="nav-group-label">Transfers</div>
        {transferItems.map(renderItem)}

        <div className="nav-group-label">Files</div>
        {fileItems.map(renderItem)}

        <div className="nav-group-label">System</div>
        {systemItems.map(renderItem)}
      </nav>

      <div className="sidebar-footer">
        <div className="footer-row">
          <div className="dot dot-green" />
          <span>Server :3847</span>
        </div>
      </div>
    </aside>
  );
}
