import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import type { Lookups, MeResponse, Prefs, Settings } from './types';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<MeResponse>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  });
}

export function useSettings(): Settings | undefined {
  const { data } = useMe();
  return data?.settings;
}

export function useCurrency() {
  return useSettings()?.currency ?? 'MAD';
}

export function usePerm(module: string, action = 'read') {
  const { data } = useMe();
  return Boolean(data?.permissions?.[module]?.[action]);
}

export function usePermissions() {
  const { data } = useMe();
  return data?.permissions ?? {};
}

export function useLookups() {
  return useQuery({
    queryKey: ['lookups'],
    queryFn: () => api.get<Lookups>('/lookups'),
    staleTime: 30_000,
  });
}

export function usePrefs() {
  return useQuery({
    queryKey: ['prefs'],
    queryFn: () => api.get<Prefs>('/prefs'),
    staleTime: 60_000,
  });
}

export function useThresholds() {
  const settings = useSettings();
  return {
    yellow: Number(settings?.taskThresholdYellowDays ?? 7),
    orange: Number(settings?.taskThresholdOrangeDays ?? 3),
  };
}
