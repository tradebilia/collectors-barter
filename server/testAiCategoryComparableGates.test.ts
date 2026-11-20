import { describe, expect, it } from 'vitest';
import { scoreComparable, type ComparableTarget, type MarketSale } from './testAiComparableEngine';

const completed = (title: string): MarketSale => ({
  title,
  price: 100,
  currency: 'USD',
  date: '2026-09-20T00:00:00.000Z',
  saleStatus: 'completed',
  priceBasis: 'sold',
  recency: 'recent',
});

describe('category-specific comparable identity gates', () => {
  it('requires sports-card player, year, manufacturer, and card number before direct valuation', () => {
    const target: ComparableTarget = {
      title: '1996 Topps Kobe Bryant #138 PSA 10',
      category: 'sports_cards',
      grade: '10',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ player: 'Kobe Bryant', year: '1996', manufacturer: 'Topps', cardNumber: '138' }),
    };
    const exact = scoreComparable(target, completed('1996 Topps Kobe Bryant #138 PSA 10'));
    const sparse = scoreComparable(target, completed('Kobe Bryant PSA 10'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity).toMatchObject({ status: 'direct_confirmed', confirmedFields: ['Player', 'Year', 'Manufacturer', 'Card #'] });
    expect(sparse.accepted).toBe(false);
    expect(sparse.categoryIdentity.status).toBe('needs_review');
    expect(sparse.exclusionReason).toContain('category-specific identity needs review');
  });

  it('blocks an explicit Pokémon card-number conflict without deleting it from the audit', () => {
    const target: ComparableTarget = {
      title: 'Pokemon Base Set Charizard #4 PSA 9',
      category: 'pokemon',
      grade: '9',
      certificationCompany: 'PSA',
      itemDetails: JSON.stringify({ cardName: 'Charizard', setName: 'Base Set', cardNumber: '4' }),
    };
    const conflict = scoreComparable(target, completed('Pokemon Base Set Charizard #3 PSA 9'));

    expect(conflict.accepted).toBe(false);
    expect(conflict.classification).toBe('rejected');
    expect(conflict.categoryIdentity).toMatchObject({ status: 'objective_conflict', conflicts: ['Card # differs (3)'] });
  });

  it('requires comic series, issue, and publisher confirmation for direct valuation', () => {
    const target: ComparableTarget = {
      title: 'Uncanny X-Men #137 CGC 9.8',
      category: 'comics',
      grade: '9.8',
      certificationCompany: 'CGC',
      itemDetails: JSON.stringify({ comicTitle: 'Uncanny X-Men', issueNumber: '137', publisher: 'Marvel' }),
    };
    const exact = scoreComparable(target, completed('Marvel Uncanny X-Men #137 CGC 9.8'));
    const wrongIssue = scoreComparable(target, completed('Marvel Uncanny X-Men #138 CGC 9.8'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongIssue.accepted).toBe(false);
    expect(wrongIssue.categoryIdentity).toMatchObject({ status: 'objective_conflict', conflicts: ['Issue # differs (138)'] });
  });

  it('requires coin year and denomination and blocks a clearly different dated coin', () => {
    const target: ComparableTarget = {
      title: '1921 Peace Dollar PCGS MS65',
      category: 'coins',
      grade: 'MS65',
      certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({ country: 'United States', denomination: '$1', year: '1921' }),
    };
    const exact = scoreComparable(target, completed('1921 Peace Dollar PCGS MS65'));
    const differentYear = scoreComparable(target, completed('1922 Peace Dollar PCGS MS65'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(differentYear.accepted).toBe(false);
    expect(differentYear.classification).toBe('rejected');
    expect(differentYear.categoryIdentity).toMatchObject({ status: 'objective_conflict', conflicts: ['Year differs (1922)'] });
  });

  it('requires Stamp issuer, Scott number, denomination, form, and stated hinged or mint condition before direct valuation', () => {
    const target: ComparableTarget = {
      title: 'United States Scott C1 24c Mint Hinged Stamp Block',
      category: 'stamps',
      itemType: 'stamp_block',
      condition: 'Mint Hinged',
      itemDetails: JSON.stringify({
        country: 'United States',
        scottNumber: 'C1',
        denomination: '24c',
        format: 'stamp block',
        hinged: 'Yes',
        mintOrUsed: 'Mint',
      }),
    };
    const exact = scoreComparable(target, completed('United States Scott C1 24c Mint Hinged Stamp Block'));
    const conflict = scoreComparable(target, completed('Canada Scott C2 6c Used Stamp Block'));
    const sparse = scoreComparable(target, completed('United States Scott C1'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity).toMatchObject({
      status: 'direct_confirmed',
      confirmedFields: expect.arrayContaining(['Hinge state']),
    });
    expect(conflict.accepted).toBe(false);
    expect(conflict.categoryIdentity).toMatchObject({
      status: 'objective_conflict',
      conflicts: expect.arrayContaining(['Country differs (canada)', 'Scott / catalog # differs (C2)', 'Denomination differs (6c)']),
    });
    expect(sparse.accepted).toBe(false);
    expect(sparse.categoryIdentity.status).toBe('needs_review');
  });

  it('normalizes equivalent Stamp denomination spellings at the final comparable gate', () => {
    const target: ComparableTarget = {
      title: 'United States Scott 352 1909 1c Unused Stamp',
      category: 'stamps',
      itemType: 'single_stamp',
      condition: 'Unused',
      itemDetails: JSON.stringify({ country: 'United States', scottNumber: '352', year: '1909', denomination: '1c', format: 'single stamp', mintOrUsed: 'Unused' }),
    };
    const equivalent = scoreComparable(target, completed('United States Scott 352 1909 1 Cent Unused Stamp'));
    const dollarMismatch = scoreComparable(target, completed('United States Scott 352 1909 $1 Unused Stamp'));

    expect(equivalent.categoryIdentity.conflicts).not.toContain('Denomination differs (1c)');
    expect(dollarMismatch.categoryIdentity.conflicts).toEqual(expect.arrayContaining([expect.stringMatching(/^Denomination differs \(/)]));
  });

  it('requires Video Game title and platform, while blocking an explicit wrong platform or object form', () => {
    const target: ComparableTarget = {
      title: 'The Legend of Zelda NES Factory Sealed',
      category: 'video_games',
      itemType: 'game',
      condition: 'Factory Sealed',
      itemDetails: JSON.stringify({
        gameTitle: 'The Legend of Zelda',
        platform: 'NES',
        objectType: 'Game',
        region: 'United States',
        edition: 'Original Release',
        sealed: 'Yes',
        upc: '045496630025',
      }),
    };
    const exact = scoreComparable(target, completed('The Legend of Zelda NES United States Original Release Factory Sealed UPC 045496630025 Game'));
    const wrongPlatform = scoreComparable(target, completed('The Legend of Zelda SNES United States Original Release Factory Sealed UPC 045496630025 Game'));
    const wrongForm = scoreComparable(target, completed('The Legend of Zelda NES United States Original Release Factory Sealed UPC 045496630025 Console'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongPlatform.accepted).toBe(false);
    expect(wrongPlatform.categoryIdentity.conflicts).toContain('Platform differs (snes)');
    expect(wrongForm.accepted).toBe(false);
    expect(wrongForm.categoryIdentity.conflicts).toContain('Object form differs (console)');
  });

  it('canonicalizes boolean Complete in Box metadata to the same CIB package state used by titles', () => {
    const target: ComparableTarget = {
      title: 'Super Mario Bros. 2 NES', category: 'video_games', itemType: 'game',
      itemDetails: JSON.stringify({ gameTitle: 'Super Mario Bros. 2', platform: 'NES', completeInBox: true, sealed: true }),
    };
    const result = scoreComparable(target, completed('Super Mario Bros. 2 NES CIB Video Game'));
    expect(result.accepted).toBe(true);
    expect(result.categoryIdentity.conflicts).not.toContain('Package state differs (cib)');
  });

  it('treats Nintendo NES as NES when the platform comes from structured candidate metadata', () => {
    const target: ComparableTarget = {
      title: 'Metroid NES Game',
      category: 'video_games',
      itemType: 'game',
      itemDetails: JSON.stringify({ gameTitle: 'Metroid', platform: 'NES', objectType: 'Game' }),
    };
    const equivalent = {
      ...completed('Metroid Nintendo NES Game'),
      itemDetails: JSON.stringify({ gameTitle: 'Metroid', platform: 'Nintendo NES', objectType: 'Game' }),
    };
    const different = {
      ...completed('Metroid SNES Game'),
      itemDetails: JSON.stringify({ gameTitle: 'Metroid', platform: 'SNES', objectType: 'Game' }),
    };
    const equivalentResult = scoreComparable(target, equivalent);
    const differentResult = scoreComparable(target, different);
    expect(equivalentResult.accepted).toBe(true);
    expect(equivalentResult.categoryIdentity.conflicts).not.toContain('Platform differs (nintendo nes)');
    expect(differentResult.accepted).toBe(false);
    expect(differentResult.categoryIdentity.conflicts).toContain('Platform differs (snes)');
  });

  it('treats Microsoft Xbox 360 as Xbox 360, but still rejects a different Xbox generation', () => {
    const target: ComparableTarget = {
      title: 'Call of Duty World at War Xbox 360',
      category: 'video_games',
      itemType: 'game',
      itemDetails: JSON.stringify({ gameTitle: 'Call of Duty World at War', platform: 'Xbox 360', objectType: 'Game' }),
    };
    const manufacturerPrefixed = scoreComparable(target, completed('Call of Duty World at War Microsoft Xbox 360 Game'));
    const wrongGeneration = scoreComparable(target, completed('Call of Duty World at War Microsoft Xbox One Game'));

    expect(manufacturerPrefixed.accepted).toBe(true);
    expect(manufacturerPrefixed.categoryIdentity.status).toBe('direct_confirmed');
    expect(manufacturerPrefixed.categoryIdentity.conflicts).not.toContain('Platform differs (microsoft xbox 360)');
    expect(wrongGeneration.accepted).toBe(false);
    expect(wrongGeneration.categoryIdentity.conflicts).toContain('Platform differs (xbox_one)');
  });

  it('treats PS and Sony PlayStation as the same first-generation PlayStation platform', () => {
    const target: ComparableTarget = {
      title: 'Gran Turismo Sony PlayStation',
      category: 'video_games',
      itemType: 'game',
      itemDetails: JSON.stringify({ gameTitle: 'Gran Turismo', platform: 'PS' }),
    };
    const equivalent = scoreComparable(target, completed('Gran Turismo Sony PlayStation Game'));
    const different = scoreComparable(target, completed('Gran Turismo Sony PlayStation 2 Game'));

    expect(equivalent.accepted).toBe(true);
    expect(different.accepted).toBe(false);
    expect(different.categoryIdentity.conflicts).toContain('Platform differs (ps2)');
  });

  it('requires Music artist and release alignment, and blocks an explicit artist or catalog conflict', () => {
    const target: ComparableTarget = {
      title: 'Miles Davis - Kind of Blue First Pressing Vinyl',
      category: 'music',
      itemDetails: JSON.stringify({
        artist: 'Miles Davis',
        releaseTitle: 'Kind of Blue',
        catalogNumber: 'CL 1355',
        recordLabel: 'Columbia',
        country: 'United States',
        format: 'Vinyl',
        pressing: 'First Pressing',
      }),
    };
    const exact = scoreComparable(target, completed('Miles Davis - Kind of Blue First Pressing Vinyl CL 1355 Columbia United States'));
    const wrongArtist = scoreComparable(target, completed('John Coltrane - Kind of Blue First Pressing Vinyl CL 1355 Columbia United States'));
    const wrongCatalog = scoreComparable(target, completed('Miles Davis - Kind of Blue First Pressing Vinyl CL 1356 Columbia United States'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongArtist.accepted).toBe(false);
    expect(wrongArtist.categoryIdentity.conflicts).toContain('Artist differs (John Coltrane)');
    expect(wrongCatalog.accepted).toBe(false);
    expect(wrongCatalog.categoryIdentity.conflicts).toContain('Catalog # differs (CL1356)');
  });

  it('requires Disney Pin number, event, edition, and single-versus-lot form when they are supplied', () => {
    const target: ComparableTarget = {
      title: 'Disney Mickey Mouse D23 Pin #123 LE 500',
      category: 'disney_pins',
      itemType: 'single_pin',
      itemDetails: JSON.stringify({
        pinName: 'Mickey Mouse',
        character: 'Mickey Mouse',
        pinNumber: '123',
        pinTradingEvent: 'D23',
        limitedEdition: 'LE 500',
        editionSize: '500',
        itemForm: 'single pin',
      }),
    };
    const exact = scoreComparable(target, completed('Disney Mickey Mouse D23 Pin #123 LE 500'));
    const wrongNumber = scoreComparable(target, completed('Disney Mickey Mouse D23 Pin #124 LE 500'));
    const lot = scoreComparable(target, completed('Disney Mickey Mouse D23 Pin #123 LE 500 Lot of 4 Pins'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongNumber.accepted).toBe(false);
    expect(wrongNumber.categoryIdentity.conflicts).toContain('Pin # differs (124)');
    expect(lot.accepted).toBe(false);
    expect(lot.categoryIdentity.conflicts).toContain('Pin form differs (lot)');
  });

  it('requires vintage-toy identity anchors and blocks explicit brand, packaging, or model conflicts', () => {
    const target: ComparableTarget = {
      title: '1984 Hasbro Transformers Optimus Prime G1-OP Factory Sealed',
      category: 'vintage_toys',
      itemType: 'action_figure',
      condition: 'Factory Sealed',
      itemDetails: JSON.stringify({
        toyName: 'Optimus Prime',
        brand: 'Hasbro',
        franchise: 'Transformers',
        year: '1984',
        setNumber: 'G1-OP',
        packagingType: 'sealed',
        complete: 'yes',
      }),
    };
    const exact = scoreComparable(target, completed('1984 Hasbro Transformers Optimus Prime G1-OP Factory Sealed Complete'));
    const wrongBrand = scoreComparable(target, completed('1984 Mattel Transformers Optimus Prime G1-OP Factory Sealed Complete'));
    const opened = scoreComparable(target, completed('1984 Hasbro Transformers Optimus Prime G1-OP Opened Complete'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongBrand.accepted).toBe(false);
    expect(wrongBrand.categoryIdentity.conflicts).toContain('Brand differs (mattel)');
    expect(opened.accepted).toBe(false);
    expect(opened.categoryIdentity.conflicts).toContain('Packaging differs (opened)');
  });

  it('requires autograph signer and signed-item form while blocking explicit authentication or certificate conflicts', () => {
    const target: ComparableTarget = {
      title: 'Wayne Gretzky Signed Hockey Puck JSA Certificate AB1234',
      category: 'autographs',
      itemType: 'signed_item',
      itemDetails: JSON.stringify({
        signer: 'Wayne Gretzky',
        signedItemType: 'Hockey Puck',
        authenticationCompany: 'JSA',
        certificateNumber: 'AB1234',
      }),
    };
    const exact = scoreComparable(target, completed('Wayne Gretzky Signed Hockey Puck JSA Certificate AB1234'));
    const wrongForm = scoreComparable(target, completed('Wayne Gretzky Signed Football JSA Certificate AB1234'));
    const wrongAuth = scoreComparable(target, completed('Wayne Gretzky Signed Hockey Puck PSA DNA Certificate AB1234'));
    const wrongCertificate = scoreComparable(target, completed('Wayne Gretzky Signed Hockey Puck JSA Certificate ZX9999'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongForm.accepted).toBe(false);
    expect(wrongForm.categoryIdentity.conflicts).toContain('Signed item form differs (football)');
    expect(wrongAuth.accepted).toBe(false);
    expect(wrongAuth.categoryIdentity.conflicts).toContain('Authentication company differs (psa_dna)');
    expect(wrongCertificate.accepted).toBe(false);
    expect(wrongCertificate.categoryIdentity.conflicts).toContain('Certificate differs (ZX9999)');
  });

  it('treats UDA and Upper Deck Authenticated as the same Autographs company in final admission', () => {
    const target: ComparableTarget = {
      title: 'Michael Jordan Signed Basketball UDA COA',
      category: 'autographs',
      itemType: 'signed_item',
      itemDetails: JSON.stringify({
        signer: 'Michael Jordan',
        signedItemType: 'Basketball',
        authenticationIncluded: 'Yes',
        authenticationCompany: 'UDA',
      }),
    };
    const equivalent = scoreComparable(target, completed('Michael Jordan Signed Basketball Upper Deck Authenticated COA'));
    const different = scoreComparable(target, completed('Michael Jordan Signed Basketball Steiner COA'));

    expect(equivalent.categoryIdentity.status).toBe('direct_confirmed');
    expect(equivalent.categoryIdentity.conflicts).not.toContain(expect.stringMatching(/authentication company/i));
    expect(different.accepted).toBe(false);
    expect(different.categoryIdentity.conflicts.some((value) => /authentication company/i.test(value))).toBe(true);
  });

  it('requires movie title and supplied format, edition, region, and package state', () => {
    const target: ComparableTarget = {
      title: 'Blade Runner 2049 4K SteelBook United States Factory Sealed',
      category: 'movies',
      condition: 'Factory Sealed',
      itemDetails: JSON.stringify({
        title: 'Blade Runner 2049',
        format: '4K',
        edition: 'SteelBook',
        region: 'United States',
        sealed: 'Yes',
        releaseYear: '2019',
      }),
    };
    const exact = scoreComparable(target, completed('Blade Runner 2049 4K SteelBook United States Factory Sealed 2019'));
    const wrongFormat = scoreComparable(target, completed('Blade Runner 2049 DVD SteelBook United States Factory Sealed 2019'));
    const wrongEdition = scoreComparable(target, completed("Blade Runner 2049 4K Director's Cut United States Factory Sealed 2019"));
    const wrongRegion = scoreComparable(target, completed('Blade Runner 2049 4K SteelBook Japan Factory Sealed 2019'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongFormat.accepted).toBe(false);
    expect(wrongFormat.categoryIdentity.conflicts).toContain('Format differs (dvd)');
    expect(wrongEdition.accepted).toBe(false);
    expect(wrongEdition.categoryIdentity.conflicts).toContain('Edition differs (directors_cut)');
    expect(wrongRegion.accepted).toBe(false);
    expect(wrongRegion.categoryIdentity.conflicts).toContain('Region differs (japan)');
  });

  it('requires a matching coin variety and mint mark when supplied, and treats a different coin year as an objective conflict', () => {
    const target: ComparableTarget = {
      title: '1921-D Peace Dollar VAM-1A PCGS MS65',
      category: 'coins',
      grade: 'MS65',
      certificationCompany: 'PCGS',
      itemDetails: JSON.stringify({
        country: 'United States',
        denomination: '$1',
        year: '1921',
        mintMark: 'D',
        variety: 'VAM-1A',
      }),
    };
    const exact = scoreComparable(target, completed('1921-D Peace Dollar VAM-1A PCGS MS65'));
    const wrongMint = scoreComparable(target, completed('1921-S Peace Dollar VAM-1A PCGS MS65'));
    const wrongVariety = scoreComparable(target, completed('1921-D Peace Dollar VAM-2 PCGS MS65'));
    const wrongYear = scoreComparable(target, completed('1922-D Peace Dollar VAM-1A PCGS MS65'));
    const wrongCountry = scoreComparable(target, completed('1921-D Canada Peace Dollar VAM-1A PCGS MS65'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongMint.accepted).toBe(false);
    expect(wrongMint.categoryIdentity.conflicts).toContain('Mint mark differs (S)');
    expect(wrongVariety.accepted).toBe(false);
    expect(wrongVariety.categoryIdentity.conflicts).toContain('Variety differs (vam2)');
    expect(wrongYear.accepted).toBe(false);
    expect(wrongYear.categoryIdentity.conflicts).toContain('Year differs (1922)');
    expect(wrongCountry.accepted).toBe(false);
    expect(wrongCountry.categoryIdentity.conflicts).toContain('Country differs (canada)');
  });

  it('requires stated toy form and release variant while retaining sparse titles for review', () => {
    const target: ComparableTarget = {
      title: '1984 Kenner Star Wars Luke Skywalker First Release Action Figure',
      category: 'vintage_toys',
      itemType: 'action_figure',
      itemDetails: JSON.stringify({
        toyNameCharacter: 'Luke Skywalker',
        brand: 'Kenner',
        franchise: 'Star Wars',
        year: '1984',
        objectType: 'Action Figure',
        releaseType: 'First Release',
      }),
    };
    const exact = scoreComparable(target, completed('1984 Kenner Star Wars Luke Skywalker First Release Action Figure'));
    const wrongForm = scoreComparable(target, completed('1984 Kenner Star Wars Luke Skywalker First Release Vehicle'));
    const wrongVariant = scoreComparable(target, completed('1984 Kenner Star Wars Luke Skywalker Second Release Action Figure'));
    const sparse = scoreComparable(target, completed('1984 Kenner Star Wars Luke Skywalker Action Figure'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongForm.accepted).toBe(false);
    expect(wrongForm.categoryIdentity.conflicts).toContain('Toy form differs (vehicle)');
    expect(wrongVariant.accepted).toBe(false);
    expect(wrongVariant.categoryIdentity.conflicts).toContain('Variant / release differs (second_release)');
    expect(sparse.accepted).toBe(false);
    expect(sparse.classification).toBe('contextual');
    expect(sparse.categoryIdentity.unconfirmedFields).toContain('Variant / release');
  });

  it('requires a stated autograph inscription when supplied and blocks a conflicting inscription', () => {
    const target: ComparableTarget = {
      title: 'Wayne Gretzky Signed Hockey Puck HOF 99 JSA',
      category: 'autographs',
      itemType: 'signed_item',
      itemDetails: JSON.stringify({
        signer: 'Wayne Gretzky',
        signedItemType: 'Hockey Puck',
        authenticationCompany: 'JSA',
        inscription: 'HOF 99',
      }),
    };
    const exact = scoreComparable(target, completed('Wayne Gretzky Signed Hockey Puck HOF 99 JSA'));
    const wrongInscription = scoreComparable(target, completed('Wayne Gretzky Signed Hockey Puck HOF 98 JSA'));
    const noInscription = scoreComparable(target, completed('Wayne Gretzky Signed Hockey Puck JSA'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongInscription.accepted).toBe(false);
    expect(wrongInscription.categoryIdentity.conflicts).toContain('Inscription differs (hof_98)');
    expect(noInscription.accepted).toBe(false);
    expect(noInscription.classification).toBe('contextual');
    expect(noInscription.categoryIdentity.unconfirmedFields).toContain('Inscription');
  });

  it('requires a supplied poster format and dimensions, while preserving an unspecified poster as review evidence', () => {
    const target: ComparableTarget = {
      title: 'Star Wars 1977 Original One Sheet Poster 27x40',
      category: 'movies',
      itemType: 'poster',
      itemDetails: JSON.stringify({
        title: 'Star Wars',
        collectibleType: 'Poster',
        posterFormat: 'One Sheet',
        posterSize: '27 x 40',
        releaseYear: '1977',
      }),
    };
    const exact = scoreComparable(target, completed('Star Wars 1977 Original One Sheet Poster 27x40'));
    const wrongFormat = scoreComparable(target, completed('Star Wars 1977 Original Quad Poster 30x40'));
    const wrongSize = scoreComparable(target, completed('Star Wars 1977 Original One Sheet Poster 24x36'));
    const sparse = scoreComparable(target, completed('Star Wars 1977 Original Poster'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongFormat.accepted).toBe(false);
    expect(wrongFormat.categoryIdentity.conflicts).toContain('Poster format differs (quad)');
    expect(wrongSize.accepted).toBe(false);
    expect(wrongSize.categoryIdentity.conflicts).toContain('Poster size differs (24x36)');
    expect(sparse.accepted).toBe(false);
    expect(sparse.classification).toBe('contextual');
    expect(sparse.categoryIdentity.unconfirmedFields).toEqual(expect.arrayContaining(['Poster format', 'Poster size']));
  });

  it('requires prop type and screen-used state for movie memorabilia', () => {
    const target: ComparableTarget = {
      title: 'Darth Vader 1977 Screen Used Helmet Prop',
      category: 'movies',
      itemType: 'prop',
      itemDetails: JSON.stringify({
        title: 'Darth Vader',
        collectibleType: 'Screen Used Prop',
        propType: 'Helmet',
        screenUsed: 'Yes',
        releaseYear: '1977',
      }),
    };
    const exact = scoreComparable(target, completed('Darth Vader 1977 Screen Used Helmet Prop'));
    const wrongProp = scoreComparable(target, completed('Darth Vader 1977 Screen Used Mask Prop'));
    const replica = scoreComparable(target, completed('Darth Vader 1977 Replica Helmet Prop'));

    expect(exact.accepted).toBe(true);
    expect(exact.categoryIdentity.status).toBe('direct_confirmed');
    expect(wrongProp.accepted).toBe(false);
    expect(wrongProp.categoryIdentity.conflicts).toContain('Prop type differs (mask)');
    expect(replica.accepted).toBe(false);
    expect(replica.categoryIdentity.conflicts).toContain('Screen-use state differs (replica)');
  });
});
