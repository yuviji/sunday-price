// Loaded before every test file (npm test): a test that reaches for the network fails instead of
// calling a live API. Live calls take an injected fetcher in tests.
globalThis.fetch = async (input) => {
  throw new Error(`network call in a test: ${input instanceof Request ? input.url : String(input)}`);
};
