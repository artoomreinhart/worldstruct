import type { RendererApi } from './api';

export const BATTLEFIELDS = {
  meadow: 'Meadow',
  ridge: 'High ridge',
  lake: 'Twin lakes',
  woods: 'Pine woods',
  coast: 'Coast',
} as const;

export interface TrialArmy {
  size: number;
  era: number;
}

export interface TrialSettings {
  terrain: keyof typeof BATTLEFIELDS;
  seed: number;
  armies: [TrialArmy, TrialArmy];
}

export const BANNERS = [
  { name: 'Ember', color: 0xd44635 },
  { name: 'Tide', color: 0x2186da },
] as const;
export const TRIAL_LIMITS = { min: 50, max: 5000 };

export interface TrialMoment {
  step: number;
  title: string;
}

export interface BattleTrial {
  moments: TrialMoment[];
  renderer: RendererApi;
  id: number;
  rate: number;
  onFrame?: () => void;
  dispose(): void;
}
