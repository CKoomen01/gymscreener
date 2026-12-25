// «Mine varsler»: lagres bare i nettleseren. For e-post kopieres listen til en GitHub-secret.
import { createContext, useContext } from 'react';

export const WatchContext = createContext(null);
export const useWatches = () => useContext(WatchContext);

export const newId = () => Math.random().toString(36).slice(2, 10);
// Koden som limes inn som secret. Bare feltene e-postskriptet trenger.
export const watchCode = (list) => JSON.stringify(list.map(({ id, t, n, k, c, sc, u, max, end }) => ({ id, t, n, k, c, sc: sc?.length ? sc : undefined, u, max, end })));
