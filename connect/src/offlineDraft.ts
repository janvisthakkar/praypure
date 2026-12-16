import * as SecureStore from 'expo-secure-store';

export const MAX_DRAFT_LINES = 41;
export const MAX_DRAFT_QUANTITY = 100000;
const VERSION = '1:';
const LINE_LENGTH = 36;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const storageOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const operations = new Map<string, Promise<unknown>>();

export type DraftQuantities = Record<string, string>;

function keyFor(userId: string) {
  if (!UUID.test(userId)) throw new Error('A valid account is required to recover the cart.');
  return `praypure.cart.${userId}`;
}

function encode(draft: DraftQuantities) {
  const lines = Object.entries(draft);
  if (lines.length > MAX_DRAFT_LINES) throw new Error('Too many products in this cart.');
  // Each ASCII record uses 32 hex characters for the product and four base-36 digits for quantity.
  // Even the largest valid cart occupies only 1,478 bytes in SecureStore.
  return VERSION + lines.map(([productId, value]) => {
    const quantity = Number(value);
    if (!UUID.test(productId) || !/^\d{1,6}$/.test(value) || quantity < 1 || quantity > MAX_DRAFT_QUANTITY) {
      throw new Error('The cart contains an invalid product or quantity.');
    }
    return productId.replace(/-/g, '') + quantity.toString(36).padStart(4, '0');
  }).join('');
}

function decode(stored: string): DraftQuantities {
  if (!stored.startsWith(VERSION)) throw new Error('This saved cart requires a compatible app version.');
  const payload = stored.slice(VERSION.length);
  if (payload.length % LINE_LENGTH !== 0 || payload.length > MAX_DRAFT_LINES * LINE_LENGTH) {
    throw new Error('The saved cart could not be read.');
  }
  const draft: DraftQuantities = {};
  for (let index = 0; index < payload.length; index += LINE_LENGTH) {
    const product = payload.slice(index, index + 32);
    const packedQuantity = payload.slice(index + 32, index + LINE_LENGTH);
    if (!/^[0-9a-f]{32}$/.test(product) || !/^[0-9a-z]{4}$/.test(packedQuantity)) {
      throw new Error('The saved cart could not be read.');
    }
    const productId = [product.slice(0, 8), product.slice(8, 12), product.slice(12, 16), product.slice(16, 20), product.slice(20)].join('-');
    const quantity = Number.parseInt(packedQuantity, 36);
    if (quantity < 1 || quantity > MAX_DRAFT_QUANTITY || Object.hasOwn(draft, productId)) {
      throw new Error('The saved cart could not be read.');
    }
    draft[productId] = String(quantity);
  }
  return draft;
}

function queue<T>(key: string, run: () => Promise<T>): Promise<T> {
  const operation = Promise.resolve(operations.get(key)).catch(() => undefined).then(run);
  operations.set(key, operation);
  const release = () => { if (operations.get(key) === operation) operations.delete(key); };
  void operation.then(release, release);
  return operation;
}

export async function loadDraft(userId: string): Promise<DraftQuantities> {
  const key = keyFor(userId);
  return queue(key, async () => {
    const record = await SecureStore.getItemAsync(key, storageOptions);
    return record === null ? {} : decode(record);
  });
}

export async function saveDraft(userId: string, draft: DraftQuantities): Promise<void> {
  const key = keyFor(userId);
  const record = encode(draft);
  return queue(key, () => Object.keys(draft).length
    ? SecureStore.setItemAsync(key, record, storageOptions)
    : SecureStore.deleteItemAsync(key, storageOptions));
}
