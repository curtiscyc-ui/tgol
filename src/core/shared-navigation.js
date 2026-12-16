// A passive navigation port keeps shared data and views independent of the shell renderer.
let navigation;

export function bindSharedNavigation({ go, render }) {
  if (typeof go !== 'function' || typeof render !== 'function') throw new TypeError('Shared navigation requires go and render callbacks.');
  navigation = { go, render };
}

function requireNavigation() {
  if (!navigation) throw new Error('Shared navigation is not configured.');
  return navigation;
}

export const goShared = (...args) => requireNavigation().go(...args);
export const renderShared = (...args) => requireNavigation().render(...args);
