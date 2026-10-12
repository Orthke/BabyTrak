import { useCallback, useEffect, useRef, useState } from 'react';

// In-app replacement for window.confirm(): `await confirm({ title, message })`
// resolves true/false, and `confirmDialog` must be rendered somewhere in the
// caller's tree for the prompt to show.
export function useConfirm() {
  const resolverRef = useRef(null);
  const [opts, setOpts] = useState(null);

  const settle = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOpts(null);
    resolve?.(result);
  }, []);

  // Unmounting mid-prompt counts as cancelling.
  useEffect(() => () => settle(false), [settle]);

  // Esc backs out, like the other confirm boxes.
  useEffect(() => {
    if (!opts) return;
    const onKey = (e) => {
      if (e.key === 'Escape') settle(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [opts, settle]);

  const confirm = useCallback(
    (next) =>
      new Promise((resolve) => {
        resolverRef.current?.(false); // a newer prompt replaces any pending one
        resolverRef.current = resolve;
        setOpts(next);
      }),
    []
  );

  const confirmDialog = opts ? (
    <div className="confirm-overlay" onClick={() => settle(false)}>
      <div className="confirm-box" onClick={(e) => e.stopPropagation()}>
        <h3>{opts.title}</h3>
        {opts.message && <p>{opts.message}</p>}
        <button className={`btn ${opts.danger ? 'btn-danger-solid' : 'btn-primary'}`} onClick={() => settle(true)}>
          {opts.confirmLabel ?? 'OK'}
        </button>
        <button className="btn btn-ghost" onClick={() => settle(false)}>
          {opts.cancelLabel ?? 'Cancel'}
        </button>
      </div>
    </div>
  ) : null;

  return { confirm, confirmDialog };
}
