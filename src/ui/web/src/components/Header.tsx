import { useEffect, useState } from 'react';

export function Header({
  totalOps,
  workspace,
  onNewOp,
  onUndo,
  onSnapshot,
  snapshots,
  onRestore,
  safetyLoading,
}: {
  totalOps: number;
  workspace: string | undefined;
  onNewOp: () => void;
  onUndo: () => void;
  onSnapshot: () => void;
  snapshots: string[];
  onRestore: (label: string) => void;
  safetyLoading: boolean;
}) {
  const [copyState, setCopyState] = useState('Copy path');
  const [snapsOpen, setSnapsOpen] = useState(false);

  useEffect(() => {
    if (copyState === 'Copy path') return;
    const timeout = window.setTimeout(() => setCopyState('Copy path'), 3000);
    return () => window.clearTimeout(timeout);
  }, [copyState]);

  async function copyPath() {
    if (!workspace) return;
    try {
      await navigator.clipboard.writeText(workspace);
      setCopyState('Copied');
    } catch {
      setCopyState('Select path to copy');
    }
  }

  return (
    <header className="header">
      <div className="studio-brand">
        <img
          src="/brand/director-icon.png"
          width="42"
          height="42"
          alt=""
          onError={(event) => {
            event.currentTarget.hidden = true;
          }}
        />
        <div>
          <h1>
            Reel<span>Shark</span>
          </h1>
          <a href="https://lukadujmovic.com" target="_blank" rel="noopener noreferrer">
            Developed by lukadujmovic.com
          </a>
        </div>
      </div>
      <div className="header-right">
        <span className="meta">
          {totalOps} op{totalOps === 1 ? '' : 's'}
        </span>
        <div className="workspace-path">
          <span>Workspace</span>
          {workspace ? (
            <>
              <input
                aria-label="Workspace path"
                readOnly
                value={workspace}
                title={workspace}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="btn-secondary header-btn-secondary"
                aria-live="polite"
                onClick={copyPath}
                title="Copy the folder to compare with your assistant’s workspace"
              >
                {copyState}
              </button>
            </>
          ) : (
            <span>{workspace === undefined ? 'Loading…' : 'Unavailable. Reload the editor.'}</span>
          )}
        </div>
        <button
          type="button"
          className="btn-secondary header-btn-secondary"
          onClick={onUndo}
          disabled={safetyLoading || totalOps === 0}
          title="Undo last op (⌘Z)"
        >
          Undo
        </button>
        <button
          type="button"
          className="btn-secondary header-btn-secondary"
          onClick={onSnapshot}
          disabled={safetyLoading || totalOps === 0}
          title="Save snapshot (⌘S)"
        >
          Snapshot
        </button>
        {snapshots.length > 0 ? (
          <div className="snapshots-dropdown">
            <button
              type="button"
              className="btn-secondary header-btn-secondary"
              onClick={() => setSnapsOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={snapsOpen}
              title="Restore from snapshot"
            >
              ⤺ {snapshots.length}
            </button>
            {snapsOpen ? (
              // Lightweight menu — clicking anywhere outside closes via the
              // click-on-item handler; an outside-click hook would be tidier
              // but isn't worth the complexity for a 1-deep dropdown.
              <div className="snapshots-menu" role="menu" onMouseLeave={() => setSnapsOpen(false)}>
                {snapshots.map((label) => (
                  <button
                    key={label}
                    type="button"
                    className="snapshot-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setSnapsOpen(false);
                      onRestore(label);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        <button type="button" className="btn-primary header-btn" onClick={onNewOp}>
          + New op
        </button>
      </div>
    </header>
  );
}
