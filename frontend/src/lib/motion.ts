// Motion helpers shared by gesture-driven UI. Springs (not CSS transitions)
// are used wherever a user can grab something mid-flight: they start from the
// live value and inherit the release velocity, so there is never a seam.

// Exponential-decay projection, as in Apple's "Designing Fluid Interfaces"
// sample code: where a value at `velocity` (px/s) would come to rest.
export function project(velocity: number, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

// Progressive resistance past an edge: the further out, the less it follows.
export function rubberband(overshoot: number, dimension: number, c = 0.55) {
  return (
    (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot))
  );
}

// Critically damped by default; a little bounce only when a flick preceded it.
export const settle = { type: "spring", bounce: 0, duration: 0.4 } as const;
export const flickSettle = { type: "spring", bounce: 0.18, duration: 0.42 } as const;
export const quickFade = { duration: 0.2, ease: [0.32, 0.72, 0, 1] } as const;
