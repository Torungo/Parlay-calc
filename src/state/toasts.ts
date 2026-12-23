import { create } from 'zustand';
type Toast = { id: number; text: string; action?: { label: string; run: () => void } };
type S = { items: Toast[]; show: (text: string, action?: Toast['action'], ms?: number) => void; dismiss: (id: number) => void };
let n = 0;
export const useToasts = create<S>((set) => ({
  items: [],
  show: (text, action, ms = action ? 8000 : 3500) => { const id = ++n; set((s) => ({ items: [...s.items.slice(-2), { id, text, action }] })); setTimeout(() => set((s) => ({ items: s.items.filter((t) => t.id !== id) })), ms); },
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
export const toast = (text: string, action?: Toast['action']) => useToasts.getState().show(text, action);
