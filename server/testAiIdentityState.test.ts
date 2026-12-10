import { describe, expect, it } from 'vitest';
import { buildMarketProfile, deterministicTradeComparison, scoreComparable } from './testAiComparableEngine';
import { extractIdentityState, extractSignatureNames, identityStateConflicts } from './testAiIdentityState';
import { normalizeEbayMarketplaceCandidate } from './ebayMarketplaceCandidate';

const date = '2026-09-20';
const sale = (title: string, price: number) => ({ title, price, currency: 'USD', date, saleStatus: 'completed' as const, priceBasis: 'sold' as const, sourceId: 'ebay', saleId: `${title}-${price}` });

describe('universal analyzer identity state', () => {
  it('distinguishes raw and graded listings', () => {
    expect(extractIdentityState({ title: '2018 Panini Luka Doncic #280 raw' }).state).toBe('raw');
    expect(extractIdentityState({ title: '2018 Panini Luka Doncic #280 PSA 10' }).state).toBe('graded');
  });

  it('treats equivalent numeric grade formatting as the same grade', () => {
    const target = extractIdentityState({ title: 'CGC comic', grade: '9.60', certificationCompany: 'CGC' });
    const sale = extractIdentityState({ title: 'CGC comic', grade: '9.6', certificationCompany: 'CGC' });
    expect(identityStateConflicts(target, sale)).not.toContain('grade differs (9.6 vs 9.60)');
  });

  it('uses PSA/WATA equivalence only for Video Games and retains the observed labels', () => {
    const target = extractIdentityState({ title: 'Zelda NES', grade: '7.50', certificationCompany: 'PSA' });
    const candidate = extractIdentityState({ title: 'Zelda NES WATA 7.5' });
    expect(identityStateConflicts(target, candidate, false, 'video_games')).toEqual([]);
    expect(identityStateConflicts(target, candidate, false, 'sports_cards').join(' ')).toContain('grading company differs');
    expect(identityStateConflicts(target, candidate).join(' ')).toContain('grading company differs');
    expect(candidate.grader).toBe('wata');
  });

  it('recognizes AMG in the final identity-state comparison without weakening real grader conflicts', () => {
    const target = extractIdentityState({ title: 'Guns N Roses Lies', grade: '5', certificationCompany: 'AMG' });
    const candidate = extractIdentityState({ title: 'Guns N Roses Lies Graded AMG 5' });
    expect(candidate.state).toBe('graded');
    expect(candidate.grader).toBe('amg');
    expect(candidate.grade).toBe('5');
    expect(identityStateConflicts(target, candidate, false, 'music')).toEqual([]);

    const differentGrader = extractIdentityState({ title: 'Guns N Roses Lies Graded PSA 5' });
    expect(identityStateConflicts(target, differentGrader, false, 'music').join(' ')).toContain('grading company differs');
  });

  it('does not equate two different nonnumeric grades merely because both numeric parsers return null', () => {
    const target = extractIdentityState({ title: 'Coin PCGS', grade: 'MS65', certificationCompany: 'PCGS' });
    const candidate = extractIdentityState({ title: 'Coin PCGS', grade: 'MS66', certificationCompany: 'PCGS' });
    expect(identityStateConflicts(target, candidate, false, 'coins').join(' ')).toContain('grade differs');
    expect(identityStateConflicts(target, { ...candidate, grade: 'PR65' }, false, 'coins').join(' ')).toContain('grade differs');
    expect(identityStateConflicts(target, { ...candidate, grade: 'MS65+' }, false, 'coins').join(' ')).toContain('grade differs');
    expect(identityStateConflicts(target, { ...candidate, grade: 'MS65' }, false, 'coins')).toEqual([]);
  });

  it('rejects a graded candidate for a raw target and a raw candidate for a graded target', () => {
    const rawTarget = { title: '2018 Panini Prizm Luka Doncic #280', category: 'sports_cards', itemDetails: JSON.stringify({ cardNumber: '280' }) };
    const gradedTarget = { ...rawTarget, title: `${rawTarget.title} PSA 10`, grade: '10', certificationCompany: 'PSA' };
    expect(scoreComparable(rawTarget, sale('2018 Panini Prizm Luka Doncic #280 PSA 10', 100)).accepted).toBe(false);
    expect(scoreComparable(gradedTarget, sale('2018 Panini Prizm Luka Doncic #280 raw', 100)).accepted).toBe(false);
  });

  it('rejects lots and explicit negative listing signals', () => {
    const target = { title: '1996 Topps Kobe Bryant #138 PSA 10', category: 'sports_cards', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ cardNumber: '138' }) };
    const lot = scoreComparable(target, sale('1996 Topps Kobe Bryant #138 PSA 10 lot of 3', 300));
    const proxy = scoreComparable(target, sale('1996 Topps Kobe Bryant #138 custom reprint', 20));
    expect(lot.accepted).toBe(false);
    expect(proxy.accepted).toBe(false);
  });

  it('extracts multiple signer names and rejects a different signed comic', () => {
    const details = JSON.stringify({ signed: 'Yes', signers: ['Stan Lee', 'John Romita'] });
    expect(extractSignatureNames({ title: 'Amazing Spider-Man #300', itemDetails: details })).toEqual(['stan lee', 'john romita']);
    const target = { title: 'Amazing Spider-Man #300 CGC 9.8 Signed', category: 'comics', grade: '9.8', certificationCompany: 'CGC', itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signers: ['Stan Lee'] }) };
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.8 Signed by Stan Lee', 500)).accepted).toBe(true);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.8 Signed by Stan Lee and Todd McFarlane', 500)).accepted).toBe(false);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.8 Signed by Todd McFarlane', 500)).accepted).toBe(false);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.8 Signed', 500)).accepted).toBe(false);
  });

  it('reads the comic inventory signatures field instead of relying on the title', () => {
    const details = JSON.stringify({ signed: 'yes', numberOfSignatures: '2', signatures: ['Stan Lee', 'Todd McFarlane'] });
    expect(extractSignatureNames({ title: 'Amazing Spider-Man #300 Signed by Stan Lee', itemDetails: details })).toEqual(['stan lee', 'todd mcfarlane']);
    const target = { title: 'Amazing Spider-Man #300 CGC 9.6 Signed by Stan Lee', category: 'comics', grade: '9.6', certificationCompany: 'CGC', itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'yes', numberOfSignatures: '2', signatures: ['Stan Lee', 'Todd McFarlane'] }) };
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by Stan Lee and Todd McFarlane', 500)).accepted).toBe(true);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by Stan Lee', 500)).accepted).toBe(false);
  });

  it('aligns eBay Signed By with comic Signatures and requires the complete signer set', () => {
    const candidate = normalizeEbayMarketplaceCandidate({
      title: 'Amazing Spider-Man #300 Marvel CGC 9.6 Signed',
      localizedAspects: [{ name: 'Signed By', value: 'Stan Lee, Todd McFarlane' }],
    });
    const target = { title: 'Amazing Spider-Man #300 CGC 9.6 Signed', category: 'comics', grade: '9.6', certificationCompany: 'CGC', itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signatures: ['Stan Lee', 'Todd McFarlane'], certificationNumber: 'TARGET-123' }) };
    const candidateState = extractIdentityState({ title: candidate.title, itemDetails: JSON.stringify(candidate.structuredMetadata) });
    expect(candidate.structuredMetadata).toMatchObject({ itemSpecifics: { signatures: 'Stan Lee, Todd McFarlane' } });
    expect(candidateState.signatureNames).toEqual(['stan lee', 'todd mcfarlane']);
    expect(identityStateConflicts(extractIdentityState(target), candidateState, true, 'comics')).toEqual([]);
    expect(scoreComparable(target, {
      ...sale(candidate.title, 500),
      normalizedStructuredMetadata: { ...candidate.structuredMetadata, itemSpecifics: { ...candidate.structuredMetadata.itemSpecifics, certificationNumber: 'CANDIDATE-999' } },
    }).accepted).toBe(true);

    const oneSigner = normalizeEbayMarketplaceCandidate({
      title: 'Amazing Spider-Man #300 Marvel CGC 9.6 Signed',
      localizedAspects: [{ name: 'Signed By', value: 'Stan Lee' }],
    });
    const oneSignerState = extractIdentityState({ title: oneSigner.title, itemDetails: JSON.stringify(oneSigner.structuredMetadata) });
    expect(identityStateConflicts(extractIdentityState(target), oneSignerState, true, 'comics').join(' ')).toContain('signature name set differs');
    expect(scoreComparable(target, { ...sale(oneSigner.title, 500), normalizedStructuredMetadata: oneSigner.structuredMetadata }).accepted).toBe(false);
  });

  it('treats common Mc-name spacing as the same signer without relaxing exact signer sets', () => {
    const target = { title: 'Amazing Spider-Man #300 CGC 9.6 Signed', category: 'comics', grade: '9.6', certificationCompany: 'CGC', itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signers: ['Todd McFarlane'] }) };
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by Todd Mc Farlane', 500)).accepted).toBe(true);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by Todd Mc Farlane and Stan Lee', 500)).accepted).toBe(false);
  });

  it('does not attach comic descriptors to a McFarlane signer name', () => {
    expect(extractSignatureNames({
      title: 'Amazing Spider-Man #300 Signed by Stan Lee & Todd Mc Farlane First Full Appearance to Venom - CGC 9.6',
    })).toEqual(['stan lee', 'todd mcfarlane']);
  });

  it('parses signer names after Signed without requiring the word by', () => {
    expect(extractSignatureNames({
      title: 'Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee (1988, Marvel)',
    })).toEqual(['todd mcfarlane', 'stan lee']);
    const target = { title: 'Amazing Spider-Man #300 CGC 9.6 Signed', category: 'comics', grade: '9.6', certificationCompany: 'CGC', itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signatures: ['Todd McFarlane', 'Stan Lee'] }) };
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 CGC 9.6 Signed Todd McFarlane & Stan Lee (1988, Marvel)', 2500)).accepted).toBe(true);
  });

  it('does not attach trailing comic descriptors to a single title-derived signer', () => {
    const title = 'Iron Man #126 1979 Newsstand Signed Bob Layton TOS #39 Homage Marvel';
    expect(extractSignatureNames({ title })).toEqual(['bob layton']);

    const target = {
      title: 'Iron Man #126 CGC 9.4 Signed by Bob Layton',
      category: 'comics',
      grade: '9.4',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ issueNumber: '126', publisher: 'Marvel', signatures: ['Bob Layton'] }),
    };
    const matchingState = extractIdentityState({ title: `${title} CGC 9.4` });
    expect(identityStateConflicts(extractIdentityState(target), matchingState, true, 'comics')).not.toContain('signature name set differs');
    const differentSignerState = extractIdentityState({ title: 'Iron Man #126 1979 Newsstand Signed John Romita TOS #39 Homage Marvel CGC 9.4' });
    expect(identityStateConflicts(extractIdentityState(target), differentSignerState, true, 'comics')).toContain('signature name set differs (john romita vs bob layton)');
  });

  it('allows one-character signer typos but does not broadly fuzzy-match different people', () => {
    const target = { title: 'Amazing Spider-Man #300 CGC 9.6 Signed', category: 'comics', grade: '9.6', certificationCompany: 'CGC', itemDetails: JSON.stringify({ issueNumber: '300', publisher: 'Marvel', signed: 'Yes', signers: ['David Michelinie'] }) };
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by David Michelini', 500)).accepted).toBe(true);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by David Michelson', 500)).accepted).toBe(false);
    expect(scoreComparable(target, sale('Amazing Spider-Man #300 Marvel CGC 9.6 Signed by David Michelinie and Stan Lee', 500)).accepted).toBe(false);
  });

  it('rejects a complete card set when the selected item is a single card', () => {
    const target = extractIdentityState({ title: '1986-87 Fleer #57 Michael Jordan Rookie Card PSA GEM MT 10', certificationCompany: 'PSA' });
    const completeSet = extractIdentityState({ title: '1986-87 Fleer Basketball PSA-Graded Near Complete Set (131/132) – Includes #57 Michael Jordan Rookie Card PSA GEM MT 10' });
    expect(completeSet.lot).toBe(true);
    expect(identityStateConflicts(target, completeSet)).toContain('single item versus lot/bundle differs');
  });

  it('requires five clean accepted sales per side before a definitive verdict', () => {
    const target = { title: '1996 Topps Kobe Bryant #138 PSA 10', category: 'sports_cards', grade: '10', certificationCompany: 'PSA', itemDetails: JSON.stringify({ player: 'Kobe Bryant', year: '1996', manufacturer: 'Topps', cardNumber: '138' }) };
    const left = buildMarketProfile(target, [100, 105, 110].map((p) => sale(target.title, p)));
    const right = buildMarketProfile(target, [130, 135, 140].map((p) => sale(target.title, p)));
    expect(left.marketRange.supported).toBe(true);
    expect(deterministicTradeComparison(left, right).verdict).toBe('Insufficient Evidence');
  });
});
