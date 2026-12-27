// Vite supplies the deployment prefix. Tests render without Vite.
export const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
