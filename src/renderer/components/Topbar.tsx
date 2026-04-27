import React, { useState, useEffect } from 'react';
import { ipc } from '../lib/ipc';
import type { ToastItem } from '../App';

// ── Topbar ────────────────────────────────────────────────

interface TopbarProps {
  title: string;
  onPairDevice: () => void;
}

export function Topbar({ title, onPairDevice }: TopbarProps) {
  return (
    <div className="topbar">
      <div className="topbar-left">
        <span className="topbar-title">{title}</span>
      </div>
      <div className="topbar-right">
        <button className="btn btn-sm" onClick={onPairDevice}>
          <svg viewBox="0 0 13 13"><rect x="1" y="1" width="4" height="4" rx="0.5"/><rect x="8" y="1" width="4" height="4" rx="0.5"/><rect x="1" y="8" width="4" height="4" rx="0.5"/><path d="M8 8h1M10 8h1M8 10h2M11 10v1M11 8v1"/></svg>
          Pair device
        </button>
      </div>
    </div>
  );
}

// ── Toast ─────────────────────────────────────────────────

interface ToastProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TOAST_COLORS: Record<ToastItem['type'], string> = {
  success: 'var(--success)',
  danger: 'var(--danger)',
  warning: 'var(--warning)',
  info: 'var(--muted)',
};

const TOAST_ICONS: Record<ToastItem['type'], string> = {
  success: '✓',
  danger: '✕',
  warning: '!',
  info: '·',
};

const toastContainerStyle: React.CSSProperties = {
  position: 'fixed',
  bottom: 18,
  right: 18,
  zIndex: 300,
  display: 'flex',
  flexDirection: 'column',
  gap: 7,
};

const toastStyle: React.CSSProperties = {
  background: 'var(--surface2)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  padding: '9px 13px',
  fontSize: 12.5,
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  minWidth: 240,
  maxWidth: 320,
  animation: 'toast-in 200ms ease',
};

export function Toast({ toasts, onDismiss }: ToastProps) {
  return (
    <>
      <style>{`
        @keyframes toast-in {
          from { opacity: 0; transform: translateX(12px); }
          to   { opacity: 1; transform: translateX(0); }
        }
      `}</style>
      <div style={toastContainerStyle}>
        {toasts.map((t) => (
          <div key={t.id} style={toastStyle}>
            <span style={{
              width: 16, height: 16, borderRadius: '50%',
              background: TOAST_COLORS[t.type],
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0, fontSize: 10, fontWeight: 700, color: '#0d1117',
            }}>
              {TOAST_ICONS[t.type]}
            </span>
            <span style={{ flex: 1, fontSize: 12.5 }}>{t.message}</span>
            <span
              onClick={() => onDismiss(t.id)}
              style={{ cursor: 'pointer', color: 'var(--subtle)', fontSize: 16, lineHeight: 1 }}
            >×</span>
          </div>
        ))}
      </div>
    </>
  );
}

// ── QRModal ───────────────────────────────────────────────

interface QRModalProps {
  onClose: () => void;
  addToast: (msg: string, type?: ToastItem['type']) => void;
}

export function QRModal({ onClose, addToast }: QRModalProps) {
  const [qrData, setQrData] = useState<{ qrDataUrl: string; url: string; expiresAt: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [countdown, setCountdown] = useState(0);

  const generateQR = async () => {
    setLoading(true);
    try {
      const data = await ipc.pairing.generateQR();
      setQrData(data);
      setCountdown(Math.floor((data.expiresAt - Date.now()) / 1000));
    } catch {
      addToast('Failed to generate QR code', 'danger');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { generateQR(); }, []);

  useEffect(() => {
    if (!qrData) return;
    const t = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) { clearInterval(t); return 0; }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [qrData]);

  const copyLink = async () => {
    if (!qrData) return;
    await navigator.clipboard.writeText(qrData.url);
    addToast('Link copied', 'success');
  };

  const formatCountdown = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <span className="modal-title">Pair a device</span>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={onClose}>
            <svg viewBox="0 0 13 13"><path d="M1.5 1.5l10 10M11.5 1.5l-10 10"/></svg>
          </button>
        </div>
        <div className="modal-body">
          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--muted)' }}>
              Generating QR code…
            </div>
          ) : qrData ? (
            <>
              <div style={{
                width: 200, height: 200, background: '#fff',
                borderRadius: 4, margin: '0 auto 14px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                overflow: 'hidden',
              }}>
                <img src={qrData.qrDataUrl} alt="QR code" style={{ width: '100%', height: '100%' }} />
              </div>
              <div style={{
                fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)',
                textAlign: 'center', wordBreak: 'break-all', marginBottom: 12,
              }}>
                {qrData.url}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', lineHeight: 1.6 }}>
                Scan from phone camera or open the URL in a mobile browser.
                {countdown > 0 && (
                  <> Expires in <span style={{ color: 'var(--text)' }}>{formatCountdown(countdown)}</span>.</>
                )}
                {countdown === 0 && <span style={{ color: 'var(--warning)' }}> Token expired.</span>}
              </div>
            </>
          ) : null}
        </div>
        <div className="modal-footer">
          <button className="btn btn-sm btn-ghost" onClick={copyLink}>Copy link</button>
          <button className="btn btn-sm" onClick={generateQR}>Regenerate</button>
          <button className="btn btn-sm btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
