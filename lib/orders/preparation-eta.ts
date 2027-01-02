export type PreparationOrder = {
  id: string;
  status: string;
  accepted_at: string | null;
  prep_time_minutes: number | null;
};

export { getPreparationEstimate } from './preparation-eta.mjs';
