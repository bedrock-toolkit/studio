import { renderReview } from "../views.js";

// The host resolves the brick's exact input and its related layers before opening a screen.
export function open({ artifacts, presentation, reviewOptions }) {
  return renderReview(artifacts, {
    ...reviewOptions,
    panels: presentation.panels,
    notes: presentation.notes,
  });
}
