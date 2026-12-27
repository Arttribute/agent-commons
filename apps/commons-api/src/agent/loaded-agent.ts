/**
 * The agent a caller inside this service has just read, so the run need not
 * read it again. A symbol, so a request body can never supply it.
 */
export const LOADED_AGENT = Symbol('loaded-agent');
