import type { PupApi } from '../shared/api';

declare global {
  interface Window {
    readonly pup: PupApi;
  }
}
