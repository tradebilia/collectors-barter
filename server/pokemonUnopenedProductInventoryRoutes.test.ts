import { Socket } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrpcContext } from './_core/context';

// Global setup loads dotenv, but no test may use its database/provider credentials.
// These guards are installed before importing either production owner. The real
// validator, tRPC middleware and db.updateListing implementation stay unmocked.
const offline = vi.hoisted(() => {
  const fetch = vi.fn(() => { throw new Error('External network access is forbidden in this suite'); });
  vi.stubGlobal('fetch', fetch);
  return {
    fetch,
    drizzle: vi.fn(() => { throw new Error('Real database construction is forbidden in this suite'); }),
    acquire: vi.fn(),
    close: vi.fn(),
    requireDb: vi.fn(() => { throw new Error('Router database access is forbidden in this suite'); }),
    createListing: vi.fn(),
    publishDraft: vi.fn(),
    saveDraft: vi.fn(),
    updateDraft: vi.fn(),
    updateListing: vi.fn(),
    approval: vi.fn(),
  };
});

vi.mock('drizzle-orm/mysql2', () => ({ drizzle: offline.drizzle }));
vi.mock('./_core/databasePoolLifecycle', () => ({
  // Never invoke the initializer: acquisition supplies only our in-memory chain.
  createDatabasePoolLifecycle: () => ({ acquire: offline.acquire, close: offline.close }),
  closeMysql2PoolClient: vi.fn(() => { throw new Error('Real database client access is forbidden'); }),
}));
vi.mock('./db', async importOriginal => ({
  ...await importOriginal<typeof import('./db')>(),
  requireDb: offline.requireDb,
  createListing: offline.createListing,
  publishDraft: offline.publishDraft,
  saveDraft: offline.saveDraft,
  updateDraft: offline.updateDraft,
  updateListing: offline.updateListing,
}));
vi.mock('./accountApproval', () => ({
  requireMarketplaceApproval: offline.approval,
  createPendingEmailHistoryApproval: vi.fn(() => { throw new Error('Unconfigured account approval IO'); }),
}));

import { appRouter } from './routers';
import { listings, users, userProfiles } from '../drizzle/schema';

// Bypass only the ./db module mock for this separate set of live-edit tests.
// Its lifecycle and driver dependencies remain permanently fake/blocked.
const actualDb = await vi.importActual<typeof import('./db')>('./db');
const EDITIONS = ['1st Edition', 'Unlimited', 'Standard / Unmarked', 'Unknown / Unverified', 'Not Applicable'];
const LANGUAGES = ['English', 'Japanese', 'Chinese', 'Korean', 'French', 'German', 'Italian', 'Spanish', 'Portuguese', 'Other', 'Unknown'];
const USER = { id: 910001, name: 'Synthetic Inventory Owner' };
const OWNER = { ...USER, role: 'user', openId: 'synthetic-inventory-owner', isSuspended: 0 };
const LISTING_ID = 920001;
const DRAFT_ID = 930001;
const BASE = {
  title: 'Synthetic 1st Edition English sealed booster box',
  category: 'pokemon' as const,
  itemType: 'unopened_product',
  condition: 'mint' as const,
  description: 'Synthetic unopened inventory fixture, not a real collectible.',
  estimatedValue: 123,
  photos: [],
};
const ORIGINAL_SCALARS = {
  productName: '  Synthetic Product  ',
  setName: 'Synthetic Set',
  releaseYear: '01999',
  quantity: '2',
  additionalNotes: '  Retain original scalar spacing  ',
};
const ROUTE_RESULT = { synthetic: true };
const COMPLETE_ROUTES = ['createListing', 'publishDraft'] as const;
const DRAFT_ROUTES = ['saveDraft', 'updateDraft'] as const;

function caller() {
  return appRouter.createCaller({
    user: OWNER as TrpcContext['user'],
    req: { headers: {} } as TrpcContext['req'],
    res: {} as TrpcContext['res'],
  }).market;
}
function completeInput(itemDetails?: Record<string, string>) {
  return { ...BASE, draftId: DRAFT_ID, itemDetails };
}
function draftInput(categoryFields: Record<string, string>) {
  return {
    ...BASE, draftId: DRAFT_ID, title: 'Synthetic incomplete draft',
    grade: 'ungraded', graderCompany: '', categoryFields,
  };
}
function expectNoRoutePersistence() {
  for (const name of [...COMPLETE_ROUTES, ...DRAFT_ROUTES, 'updateListing'] as const) {
    expect(offline[name]).not.toHaveBeenCalled();
  }
  expect(offline.requireDb).not.toHaveBeenCalled();
  expect(offline.acquire).not.toHaveBeenCalled();
}

let socketGuard: ReturnType<typeof vi.spyOn>;
beforeAll(() => {
  // Also block non-fetch transports (including mysql2/axios) as a backstop.
  socketGuard = vi.spyOn(Socket.prototype, 'connect').mockImplementation(() => {
    throw new Error('Socket/network access is forbidden in this suite');
  });
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', offline.fetch);
  vi.stubEnv('DATABASE_URL', 'mysql://synthetic:synthetic@database.invalid/synthetic');
  vi.stubEnv('TRADEBILIA_DATABASE_TARGET', 'legacy');
  offline.acquire.mockImplementation(() => { throw new Error('No fake database configured for this test'); });
  for (const name of [...COMPLETE_ROUTES, ...DRAFT_ROUTES, 'updateListing'] as const) {
    offline[name].mockResolvedValue(ROUTE_RESULT);
  }
  offline.approval.mockResolvedValue(undefined);
});
afterEach(() => {
  expect(offline.fetch).not.toHaveBeenCalled();
  expect(socketGuard).not.toHaveBeenCalled();
  expect(offline.drizzle).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
});
afterAll(() => {
  socketGuard.mockRestore();
  vi.unstubAllGlobals();
});

describe.each(COMPLETE_ROUTES)('actual appRouter.market.%s complete-listing boundary', route => {
  it.each(EDITIONS)('accepts the exact Edition %s and preserves original scalar details', async edition => {
    const itemDetails = { ...ORIGINAL_SCALARS, edition };
    await expect(caller()[route](completeInput(itemDetails))).resolves.toEqual(ROUTE_RESULT);
    expect(offline[route]).toHaveBeenCalledTimes(1);
    const [owner, persisted] = offline[route].mock.calls[0]!;
    expect(owner).toEqual(USER);
    expect(persisted).toMatchObject(BASE);
    expect(persisted.itemDetails).toEqual(itemDetails);
    // Neither title-derived language nor a custom Other field is manufactured.
    expect(persisted.itemDetails).not.toHaveProperty('language');
    expect(persisted.itemDetails).not.toHaveProperty('customLanguage');
    expect(offline.requireDb).not.toHaveBeenCalled();
    expect(offline.acquire).not.toHaveBeenCalled();
    if (route === 'createListing') expect(offline.approval).toHaveBeenCalledWith(USER.id);
  });

  it.each([
    { name: 'omitted itemDetails', itemDetails: undefined },
    { name: 'empty itemDetails', itemDetails: {} },
    { name: 'missing Edition with Language supplied', itemDetails: { language: 'Japanese' } },
    { name: 'blank Edition', itemDetails: { edition: '' } },
  ])('rejects $name before persistence or account approval', async ({ itemDetails }) => {
    await expect(caller()[route](completeInput(itemDetails))).rejects.toMatchObject({
      code: 'BAD_REQUEST', message: 'Edition is required',
    });
    expectNoRoutePersistence();
    expect(offline.approval).not.toHaveBeenCalled();
  });

  it.each(['First Edition', '1st', 'Shadowless', 'Unlimited ', 'unlimited', ' '])(
    'rejects non-option Edition %s before persistence', async edition => {
      await expect(caller()[route](completeInput({ edition }))).rejects.toMatchObject({
        code: 'BAD_REQUEST', message: 'Select a valid Edition option',
      });
      expectNoRoutePersistence();
      expect(offline.approval).not.toHaveBeenCalled();
    },
  );

  it.each(LANGUAGES)('accepts optional Language %s as its unchanged scalar without custom text', async language => {
    const itemDetails = { ...ORIGINAL_SCALARS, edition: 'Standard / Unmarked', language };
    await expect(caller()[route](completeInput(itemDetails))).resolves.toEqual(ROUTE_RESULT);
    expect(offline[route].mock.calls[0]![1].itemDetails).toEqual(itemDetails);
    expect(itemDetails).not.toHaveProperty('customLanguage');
  });

  it('accepts explicitly blank optional Language unchanged', async () => {
    const itemDetails = { edition: 'Unlimited', language: '' };
    await expect(caller()[route](completeInput(itemDetails))).resolves.toEqual(ROUTE_RESULT);
    expect(offline[route].mock.calls[0]![1].itemDetails).toEqual(itemDetails);
  });

  it.each(['Dutch', 'English ', 'other'])('rejects non-option Language %s before persistence', async language => {
    await expect(caller()[route](completeInput({ edition: 'Unlimited', language }))).rejects.toMatchObject({
      code: 'BAD_REQUEST', message: 'Select a valid Language option',
    });
    expectNoRoutePersistence();
    expect(offline.approval).not.toHaveBeenCalled();
  });

  it('returns both field errors without writing an incomplete listing', async () => {
    await expect(caller()[route](completeInput({ language: 'Dutch' }))).rejects.toMatchObject({
      code: 'BAD_REQUEST', message: 'Edition is required. Select a valid Language option',
    });
    expectNoRoutePersistence();
  });

  it.each([
    { category: 'sports_cards' as const, itemType: 'unopened_product' },
    { category: 'coins' as const, itemType: 'unopened_product' },
    { category: 'pokemon' as const, itemType: 'single_card' },
    { category: 'pokemon' as const, itemType: 'set' },
    { category: 'pokemon' as const, itemType: 'collection_lot' },
  ])('leaves $category / $itemType outside this inventory rule', async scope => {
    for (const itemDetails of [undefined, { edition: 'Existing unrelated scalar', language: 'Existing language' }]) {
      await expect(caller()[route]({ ...completeInput(itemDetails), ...scope })).resolves.toEqual(ROUTE_RESULT);
      expect(offline[route].mock.lastCall![1].itemDetails).toEqual(itemDetails);
    }
    expect(offline[route]).toHaveBeenCalledTimes(2);
  });
});

describe.each(DRAFT_ROUTES)('actual appRouter.market.%s incomplete-draft boundary', route => {
  it.each([
    { name: 'both new fields missing', fields: { itemType: 'unopened_product' } },
    { name: 'Edition missing with plain Other Language', fields: { itemType: 'unopened_product', language: 'Other' } },
    { name: 'both new fields blank', fields: { itemType: 'unopened_product', edition: '', language: '' } },
  ])('accepts an incomplete draft with $name', async ({ fields }) => {
    const categoryFields = { ...ORIGINAL_SCALARS, ...fields };
    await expect(caller()[route](draftInput(categoryFields))).resolves.toEqual(ROUTE_RESULT);
    expect(offline[route]).toHaveBeenCalledTimes(1);
    const [owner, persisted] = offline[route].mock.calls[0]!;
    expect(owner).toEqual(USER);
    expect(persisted.categoryFields).toEqual(categoryFields);
    expect(offline.approval).not.toHaveBeenCalled();
    expect(offline.requireDb).not.toHaveBeenCalled();
    expect(offline.acquire).not.toHaveBeenCalled();
  });

  it.each(EDITIONS)('preserves supplied Edition %s and plain Other Language through draft persistence', async edition => {
    const categoryFields = { ...ORIGINAL_SCALARS, itemType: 'unopened_product', edition, language: 'Other' };
    await expect(caller()[route](draftInput(categoryFields))).resolves.toEqual(ROUTE_RESULT);
    expect(offline[route].mock.calls[0]![1].categoryFields).toEqual(categoryFields);
    expect(offline[route].mock.calls[0]![1].categoryFields).not.toHaveProperty('customLanguage');
  });
});

describe('actual appRouter.market.updateListing transport', () => {
  it('preserves details but does not pass a submitted itemType into the database edit', async () => {
    const itemDetails = { ...ORIGINAL_SCALARS, edition: 'Not Applicable', language: 'Other' };
    await expect(caller().updateListing({ ...BASE, listingId: LISTING_ID, itemType: 'single_card', itemDetails }))
      .resolves.toEqual(ROUTE_RESULT);
    expect(offline.updateListing).toHaveBeenCalledTimes(1);
    expect(offline.updateListing.mock.calls[0]![0]).toEqual(USER);
    expect(offline.updateListing.mock.calls[0]![1].itemDetails).toEqual(itemDetails);
    expect(offline.updateListing.mock.calls[0]![1]).not.toHaveProperty('itemType');
  });
});

type StoredListing = { ownerId: number; itemType: string | null };
function fakeDatabase(stored: StoredListing | null = { ownerId: USER.id, itemType: 'unopened_product' }) {
  const events: string[] = [];
  const afterUpdate = new Error('Synthetic stop AFTER the listing update, before photo/dashboard IO');
  const ownerSelections: unknown[] = [];
  const set = vi.fn();
  const listingWhere = vi.fn(async () => { events.push('listing:update:completed'); return [{ affectedRows: 1 }]; });
  const update = vi.fn((table: unknown) => {
    if (table !== listings) throw new Error('Unexpected fake table update');
    events.push('listing:update');
    return { set: (payload: unknown) => { set(payload); return { where: listingWhere }; } };
  });
  const select = vi.fn((fields?: unknown) => ({
    from: (table: unknown) => ({
      where: () => ({
        limit: async () => {
          if (table === userProfiles) {
            events.push('profile:select');
            return [{ userId: USER.id, displayName: USER.name }];
          }
          if (table === listings) {
            events.push('owner:select');
            ownerSelections.push(fields);
            return stored ? [stored] : [];
          }
          if (table === users) {
            events.push('role:select');
            return [{ role: 'user' }];
          }
          throw new Error('Unexpected fake table selection');
        },
      }),
    }),
  }));
  const transaction = vi.fn(async () => {
    // This is only a post-update sentinel, not an invented successful dashboard.
    // Validation and the actual listing UPDATE have already executed by here.
    events.push('after:update');
    throw afterUpdate;
  });
  const db = { select, update, transaction };
  offline.acquire.mockResolvedValue(db);
  return { db, events, ownerSelections, set, listingWhere, update, transaction, afterUpdate };
}
function editInput(itemDetails?: Record<string, string>, submittedType = 'single_card') {
  // The extra client type is deliberately present at runtime: the real DB owner
  // must still use the selected stored type, and must never persist this claim.
  return { ...BASE, listingId: LISTING_ID, itemType: submittedType, itemDetails };
}
function expectOwnerSelection(fake: ReturnType<typeof fakeDatabase>) {
  expect(fake.ownerSelections).toEqual([{ ownerId: listings.ownerId, itemType: listings.itemType }]);
  expect(offline.acquire).toHaveBeenCalled();
  expect(offline.requireDb).not.toHaveBeenCalled();
}
function expectNoListingUpdate(fake: ReturnType<typeof fakeDatabase>) {
  expect(fake.update).not.toHaveBeenCalled();
  expect(fake.set).not.toHaveBeenCalled();
  expect(fake.listingWhere).not.toHaveBeenCalled();
  expect(fake.transaction).not.toHaveBeenCalled();
  expect(fake.events).toEqual(['profile:select', 'owner:select']);
  expectOwnerSelection(fake);
}

describe('actual db.updateListing with a fully fake database lifecycle', () => {
  it.each(EDITIONS)('validates stored unopened type and writes Edition %s unchanged despite submitted single_card', async edition => {
    const fake = fakeDatabase();
    const itemDetails = { ...ORIGINAL_SCALARS, edition, language: 'Other' };
    await expect(actualDb.updateListing(USER, editInput(itemDetails))).rejects.toBe(fake.afterUpdate);
    expect(fake.update).toHaveBeenCalledOnce();
    expect(fake.update).toHaveBeenCalledWith(listings);
    expect(fake.listingWhere).toHaveBeenCalledOnce();
    expect(fake.set).toHaveBeenCalledOnce();
    const payload = fake.set.mock.calls[0]![0];
    expect(JSON.parse(payload.itemDetails)).toEqual(itemDetails);
    expect(payload).not.toHaveProperty('itemType');
    expect(payload.category).toBe('pokemon');
    expect(fake.events).toEqual(['profile:select', 'owner:select', 'role:select', 'listing:update', 'listing:update:completed', 'after:update']);
    expectOwnerSelection(fake);
  });

  it.each([
    { name: 'omitted details', itemDetails: undefined, message: 'Edition is required' },
    { name: 'missing Edition', itemDetails: { language: 'Other' }, message: 'Edition is required' },
    { name: 'blank Edition', itemDetails: { edition: '' }, message: 'Edition is required' },
    { name: 'invalid Edition', itemDetails: { edition: 'First Edition' }, message: 'Select a valid Edition option' },
    { name: 'padded Edition', itemDetails: { edition: 'Unlimited ' }, message: 'Select a valid Edition option' },
    { name: 'invalid Language', itemDetails: { edition: 'Unlimited', language: 'Dutch' }, message: 'Select a valid Language option' },
    { name: 'padded Language', itemDetails: { edition: 'Unlimited', language: 'English ' }, message: 'Select a valid Language option' },
  ])('cannot bypass stored unopened validation with submitted single_card: $name', async ({ itemDetails, message }) => {
    const fake = fakeDatabase();
    await expect(actualDb.updateListing(USER, editInput(itemDetails, 'single_card'))).rejects.toMatchObject({
      code: 'BAD_REQUEST', message,
    });
    expectNoListingUpdate(fake);
  });

  it('also validates stored unopened type when no client type is supplied', async () => {
    const fake = fakeDatabase();
    const { itemType: _ignored, ...input } = editInput({});
    await expect(actualDb.updateListing(USER, input)).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'Edition is required' });
    expectNoListingUpdate(fake);
  });

  it('writes omitted optional Language without inferring it from the title', async () => {
    const fake = fakeDatabase();
    const itemDetails = { ...ORIGINAL_SCALARS, edition: 'Unknown / Unverified' };
    await expect(actualDb.updateListing(USER, editInput(itemDetails))).rejects.toBe(fake.afterUpdate);
    expect(JSON.parse(fake.set.mock.calls[0]![0].itemDetails)).toEqual(itemDetails);
    expect(JSON.parse(fake.set.mock.calls[0]![0].itemDetails)).not.toHaveProperty('language');
  });

  it.each([
    { name: 'another synthetic owner', stored: { ownerId: USER.id + 1, itemType: 'unopened_product' } },
    { name: 'a missing listing', stored: null },
  ])('checks ownership before field validation for $name', async ({ stored }) => {
    const fake = fakeDatabase(stored);
    await expect(actualDb.updateListing(USER, editInput({ edition: 'Invalid', language: 'Dutch' })))
      .rejects.toThrow('Unauthorized: You can only edit your own listings');
    expectNoListingUpdate(fake);
  });

  it.each([undefined, { edition: 'Existing single-card edition', language: 'Existing language' }])(
    'does not require unopened Edition on stored single_card despite submitted unopened_product (%j)', async itemDetails => {
      const fake = fakeDatabase({ ownerId: USER.id, itemType: 'single_card' });
      await expect(actualDb.updateListing(USER, editInput(itemDetails, 'unopened_product'))).rejects.toBe(fake.afterUpdate);
      expect(fake.update).toHaveBeenCalledOnce();
      const payload = fake.set.mock.calls[0]![0];
      expect(payload.itemDetails === null ? undefined : JSON.parse(payload.itemDetails)).toEqual(itemDetails);
      expect(payload).not.toHaveProperty('itemType');
      expectOwnerSelection(fake);
    },
  );

  it('uses the submitted category with stored type and leaves non-Pokemon edits unaffected', async () => {
    const fake = fakeDatabase();
    const itemDetails = { edition: 'Existing sports edition', language: 'Existing sports language' };
    await expect(actualDb.updateListing(USER, { ...editInput(itemDetails), category: 'sports_cards' }))
      .rejects.toBe(fake.afterUpdate);
    expect(fake.update).toHaveBeenCalledOnce();
    expect(fake.set.mock.calls[0]![0].category).toBe('sports_cards');
    expect(JSON.parse(fake.set.mock.calls[0]![0].itemDetails)).toEqual(itemDetails);
    expectOwnerSelection(fake);
  });
});
