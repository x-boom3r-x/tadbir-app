import { create } from 'zustand';

export type Toast = { id: number; message: string; tone: 'success' | 'error' | 'info' };

type UiState = {
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  notificationsOpen: boolean;
  toasts: Toast[];
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setNotificationsOpen: (open: boolean) => void;
  pushToast: (message: string, tone?: Toast['tone']) => void;
  dismissToast: (id: number) => void;
};

let toastId = 0;

export const useUi = create<UiState>((set) => ({
  sidebarOpen: false,
  sidebarCollapsed: false,
  notificationsOpen: false,
  toasts: [],
  toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setNotificationsOpen: (open) => set({ notificationsOpen: open }),
  pushToast: (message, tone = 'success') => {
    const id = ++toastId;
    set((state) => ({ toasts: [...state.toasts, { id, message, tone }] }));
    setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
    }, 4200);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
