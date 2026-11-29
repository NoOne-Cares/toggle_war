import { configureStore } from "@reduxjs/toolkit";
import authReducer from "@/store/slices/auth-slice";
import treatmentReducer, {
  saveTreatmentState,
} from "@/store/slices/treatment-slice";

export const store = configureStore({
  reducer: {
    auth: authReducer,
    treatment: treatmentReducer,
  },
});

// Treatment plans survive a refresh. Writes are coalesced so a burst of taps
// costs one save.
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let lastTreatment = store.getState().treatment;
store.subscribe(() => {
  const next = store.getState().treatment;
  if (next === lastTreatment) return;
  lastTreatment = next;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveTreatmentState(next), 250);
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
