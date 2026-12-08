import { createContext, useCallback, useContext, useState } from 'react';
import { Link } from 'react-router-dom';

const Ctx = createContext(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((msg, { type = 'info', to } = {}) => {
    const id = Math.random();
    setItems((x) => [...x.slice(-2), { id, msg, type, to }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 5500);
  }, []);
  const tone = { info: 'bg-cocoa text-cream', success: 'bg-green-700 text-white', error: 'bg-red-700 text-white' };
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6">
        {items.map((t) => {
          const cls = `pointer-events-auto max-w-md rounded-2xl px-5 py-3 text-sm font-bold shadow-card rise ${tone[t.type]}`;
          return t.to ? <Link key={t.id} to={t.to} className={cls}>🔔 {t.msg}</Link> : <div key={t.id} className={cls}>{t.msg}</div>;
        })}
      </div>
    </Ctx.Provider>
  );
}
