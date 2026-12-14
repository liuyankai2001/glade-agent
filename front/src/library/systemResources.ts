import type { Resource } from "../types/workspace";

// Separate from the signed-in user's records. Populate only from a published catalog.
export const systemResources: readonly Resource[] = [];
