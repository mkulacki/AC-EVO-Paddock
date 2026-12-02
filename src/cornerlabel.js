// A corner's display name in text (TL2): its name ("Druids") when it has one, else its number ("T2").
// Kept apart from src/cornernames.js (which opens the database) so pure modules can use it.
export const cn = (c) => (c?.label || c?.name || '');
